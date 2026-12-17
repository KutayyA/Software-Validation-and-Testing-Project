const pool = require("../db");

const getStudentTask = async (taskId, studentId) => {
    const result = await pool.query(
        `SELECT t.task_id, t.task_name, t.task_description, t.task_due_date, t.task_status,
                t.task_assigned_group_id, t.task_assigned_student_id
         FROM task t
         JOIN student s ON s.student_id = $2
         WHERE t.task_id = $1
           AND (t.task_assigned_student_id = s.student_id
                OR (t.task_assigned_group_id IS NOT NULL
                    AND t.task_assigned_group_id = s.student_group_id))`,
        [taskId, studentId]
    );
    return result.rows[0] || null;
};

const getAdvisorTask = async (taskId, advisorId) => {
    const result = await pool.query(
        `SELECT t.task_id, t.task_name, t.task_description, t.task_due_date, t.task_status,
                t.task_assigned_group_id, t.task_assigned_student_id, g.group_name
         FROM task t
         LEFT JOIN project_group g ON g.group_id = t.task_assigned_group_id
         WHERE t.task_id = $1
           AND (g.group_advisor = $2 OR t.created_by = $2)`,
        [taskId, advisorId]
    );
    return result.rows[0] || null;
};

const getTaskSubmissions = async (taskId) => {
    const result = await pool.query(
        `SELECT sub.submission_id, sub.submission_task_id,
                sub.submission_status, sub.uploaded_at, sub.version_no,
                student.student_name AS uploader_name,
                student.student_surname AS uploader_surname,
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'feedback_id', f.feedback_id,
                        'text', f.feedback_text,
                        'created_at', f.created_at,
                        'advisor_name', a.advisor_name,
                        'advisor_surname', a.advisor_surname
                    ) ORDER BY f.created_at DESC)
                    FROM feedback f
                    LEFT JOIN advisor a ON a.advisor_id = f.feedback_advisor_id
                    WHERE f.feedback_submission_id = sub.submission_id
                ), '[]'::json) AS feedback
         FROM submission sub
         LEFT JOIN student ON student.student_id = sub.uploaded_by
         WHERE sub.submission_task_id = $1
         ORDER BY sub.version_no DESC, sub.uploaded_at DESC`,
        [taskId]
    );
    return result.rows;
};

const createStudentSubmission = async (taskId, studentId, filePath) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const taskResult = await client.query(
            `SELECT t.task_id, t.task_assigned_group_id
             FROM task t
             JOIN student s ON s.student_id = $2
             WHERE t.task_id = $1
               AND (t.task_assigned_student_id = s.student_id
                    OR (t.task_assigned_group_id IS NOT NULL
                        AND t.task_assigned_group_id = s.student_group_id))
             FOR UPDATE OF t`,
            [taskId, studentId]
        );
        const task = taskResult.rows[0];
        if (!task) {
            await client.query("ROLLBACK");
            return null;
        }

        const versionResult = await client.query(
            `SELECT COALESCE(MAX(version_no), 0) + 1 AS next_version
             FROM submission
             WHERE submission_task_id = $1
               AND submission_group_id IS NOT DISTINCT FROM $2`,
            [taskId, task.task_assigned_group_id]
        );
        const submissionResult = await client.query(
            `INSERT INTO submission
                (submission_task_id, submission_group_id, file_path, submission_status, uploaded_by, version_no)
             VALUES ($1, $2, $3, 'PENDING', $4, $5)
             RETURNING submission_id, submission_status, version_no, uploaded_at`,
            [taskId, task.task_assigned_group_id, filePath, studentId, versionResult.rows[0].next_version]
        );
        await client.query(
            "UPDATE task SET task_status = 'FINISHED' WHERE task_id = $1",
            [taskId]
        );
        await client.query("COMMIT");
        return submissionResult.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const requestSubmissionRevision = async (submissionId, advisorId, feedbackText) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const taskResult = await client.query(
            `SELECT t.task_id
             FROM submission sub
             JOIN task t ON t.task_id = sub.submission_task_id
             LEFT JOIN project_group g ON g.group_id = t.task_assigned_group_id
             WHERE sub.submission_id = $1
               AND (g.group_advisor = $2 OR t.created_by = $2)
             FOR UPDATE OF t`,
            [submissionId, advisorId]
        );
        const task = taskResult.rows[0];
        if (!task) {
            await client.query("ROLLBACK");
            return null;
        }

        const latestResult = await client.query(
            `SELECT submission_id, submission_status
             FROM submission
             WHERE submission_task_id = $1
             ORDER BY version_no DESC, uploaded_at DESC
             LIMIT 1
             FOR UPDATE`,
            [task.task_id]
        );
        const latest = latestResult.rows[0];
        if (!latest || latest.submission_id !== Number(submissionId) ||
            latest.submission_status === "REVISION_REQUESTED") {
            await client.query("ROLLBACK");
            return null;
        }

        const updateResult = await client.query(
            `UPDATE submission SET submission_status = 'REVISION_REQUESTED'
             WHERE submission_id = $1
             RETURNING submission_id`,
            [submissionId]
        );
        await client.query(
            `INSERT INTO feedback (feedback_submission_id, feedback_advisor_id, feedback_text)
             VALUES ($1, $2, $3)`,
            [submissionId, advisorId, feedbackText]
        );
        await client.query(
            "UPDATE task SET task_status = 'IN_PROGRESS' WHERE task_id = $1",
            [task.task_id]
        );
        await client.query("COMMIT");
        return updateResult.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const getAccessibleSubmissionFile = async (submissionId, user) => {
    const result = user.role === "STUDENT"
        ? await pool.query(
            `SELECT sub.file_path
             FROM submission sub
             JOIN task t ON t.task_id = sub.submission_task_id
             JOIN student s ON s.student_id = $2
             WHERE sub.submission_id = $1
               AND (t.task_assigned_student_id = s.student_id
                    OR (t.task_assigned_group_id IS NOT NULL
                        AND t.task_assigned_group_id = s.student_group_id
                        AND sub.submission_group_id = s.student_group_id))`,
            [submissionId, user.id]
        )
        : await pool.query(
            `SELECT sub.file_path
             FROM submission sub
             JOIN task t ON t.task_id = sub.submission_task_id
             LEFT JOIN project_group g ON g.group_id = t.task_assigned_group_id
             WHERE sub.submission_id = $1
               AND (g.group_advisor = $2 OR t.created_by = $2)`,
            [submissionId, user.id]
        );
    return result.rows[0] || null;
};

module.exports = {
    getStudentTask,
    getAdvisorTask,
    getTaskSubmissions,
    createStudentSubmission,
    requestSubmissionRevision,
    getAccessibleSubmissionFile
};
