const pool = require("../db");
const fs = require("fs");
const path = require("path");
const {
    getStudentTask,
    getAdvisorTask,
    getTaskSubmissions,
    createStudentSubmission,
    requestSubmissionRevision,
    getAccessibleSubmissionFile
} = require("../services/dashboardSubmissionService");

const removeUploadedFile = async (filePath) => {
    try {
        await fs.promises.unlink(filePath);
    } catch (error) {
        if (error.code !== "ENOENT") {
            throw error;
        }
    }
};

const getStudentDashboard = async (req, res) => {
    const studentId = req.user.id;
    const profileResult = await pool.query(
        `SELECT s.student_id, s.student_name, s.student_surname, s.student_mail,
                g.group_id, g.group_name, p.project_name,
                a.advisor_name, a.advisor_surname
         FROM student s
         LEFT JOIN project_group g ON g.group_id = s.student_group_id
         LEFT JOIN project p ON p.project_id = g.group_project
         LEFT JOIN advisor a ON a.advisor_id = g.group_advisor
         WHERE s.student_id = $1`,
        [studentId]
    );

    if (!profileResult.rows[0]) {
        return res.status(404).json({ error: "Student account was not found." });
    }

    const groupId = profileResult.rows[0].group_id;
    const [tasksResult, meetingsResult, slotsResult, groupsResult, membersResult] = await Promise.all([
        pool.query(
            `SELECT task_id, task_name, task_description, task_due_date, task_status
             FROM task
             WHERE task_assigned_student_id = $1
                OR ($2::int IS NOT NULL AND task_assigned_group_id = $2)
             ORDER BY task_due_date NULLS LAST, task_id`,
            [studentId, groupId]
        ),
        groupId
            ? pool.query(
                `SELECT m.meeting_id, m.meetting_status AS meeting_status,
                        m.meeting_scheduled_at_hour, m.meeting_scheduled_at_date,
                        a.advisor_name, a.advisor_surname
                 FROM meeting m
                 LEFT JOIN advisor a ON a.advisor_id = m.meeting_advisor
                 WHERE m.meeting_group = $1
                 ORDER BY m.meeting_scheduled_at_date, m.meeting_scheduled_at_hour`,
                [groupId]
            )
            : Promise.resolve({ rows: [] }),
        pool.query(
            `SELECT v.availability_id, v.start_time, v.end_time, v.availability_date,
                    a.advisor_name, a.advisor_surname
             FROM advisor_availability v
             JOIN advisor a ON a.advisor_id = v.availability_advisor_id
             WHERE COALESCE(v.is_booked, false) = false
               AND EXISTS (
                    SELECT 1
                    FROM student s
                    JOIN project_group g ON g.group_id = s.student_group_id
                    WHERE s.student_id = $1 AND g.group_advisor = a.advisor_id
               )
               AND (v.availability_date > CURRENT_DATE OR
                    (v.availability_date = CURRENT_DATE AND v.start_time > CURRENT_TIMESTAMP))
             ORDER BY v.availability_date, v.start_time`,
            [studentId]
        ),
        pool.query(
            `SELECT g.group_id, g.group_name, p.project_name,
                    a.advisor_name, a.advisor_surname
             FROM project_group g
             LEFT JOIN project p ON p.project_id = g.group_project
             LEFT JOIN advisor a ON a.advisor_id = g.group_advisor
             WHERE g.group_id IS DISTINCT FROM $1
             ORDER BY g.group_name`,
            [groupId]
        ),
        groupId
            ? pool.query(
                `SELECT student_id, student_name, student_surname
                 FROM student WHERE student_group_id = $1
                 ORDER BY student_name, student_surname`,
                [groupId]
            )
            : Promise.resolve({ rows: [] })
    ]);

    res.json({
        profile: profileResult.rows[0],
        tasks: tasksResult.rows,
        meetings: meetingsResult.rows,
        availableTimes: slotsResult.rows,
        groups: groupsResult.rows,
        groupMembers: membersResult.rows
    });
};

const joinStudentGroup = async (req, res) => {
    const groupId = Number(req.body.group_id);
    if (!Number.isInteger(groupId) || groupId < 1) {
        return res.status(400).json({ error: "Choose a valid group." });
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const student = await client.query(
            "SELECT student_group_id FROM student WHERE student_id = $1 FOR UPDATE",
            [req.user.id]
        );
        if (!student.rows[0]) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "Student account was not found." });
        }
        if (student.rows[0].student_group_id) {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: "You already belong to a group." });
        }

        const group = await client.query(
            "SELECT group_id FROM project_group WHERE group_id = $1 FOR UPDATE",
            [groupId]
        );
        if (!group.rows[0]) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "That group could not be found." });
        }

        const members = await client.query(
            "SELECT COUNT(*) FROM student WHERE student_group_id = $1",
            [groupId]
        );
        if (Number(members.rows[0].count) >= 2) {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: "That group is full." });
        }

        await client.query(
            "UPDATE student SET student_group_id = $1 WHERE student_id = $2",
            [groupId, req.user.id]
        );
        await client.query("COMMIT");
        res.json({ message: "You joined the group." });
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const requestStudentMeeting = async (req, res) => {
    const availabilityId = Number(req.params.availabilityId);
    if (!Number.isInteger(availabilityId) || availabilityId < 1) {
        return res.status(400).json({ error: "Choose a valid appointment time." });
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const student = await client.query(
            "SELECT student_group_id FROM student WHERE student_id = $1",
            [req.user.id]
        );
        if (!student.rows[0]) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "Student account was not found." });
        }
        const groupId = student.rows[0].student_group_id;
        if (!groupId) {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: "Join a group before requesting an appointment." });
        }

        const slot = await client.query(
            `SELECT v.availability_advisor_id, v.start_time, v.availability_date
             FROM advisor_availability v
             JOIN student s ON s.student_id = $2
             JOIN project_group g
               ON g.group_id = s.student_group_id
              AND g.group_advisor = v.availability_advisor_id
             WHERE v.availability_id = $1 AND COALESCE(v.is_booked, false) = false
             FOR UPDATE OF v`,
            [availabilityId, req.user.id]
        );
        if (!slot.rows[0]) {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: "That appointment time is no longer available." });
        }

        const booking = slot.rows[0];
        const meeting = await client.query(
            `INSERT INTO meeting
                (meeting_advisor, meeting_group, meeting_scheduled_at_hour, meeting_scheduled_at_date)
             VALUES ($1, $2, $3, $4) RETURNING meeting_id`,
            [booking.availability_advisor_id, groupId, booking.start_time, booking.availability_date]
        );
        await client.query(
            "UPDATE advisor_availability SET is_booked = true WHERE availability_id = $1",
            [availabilityId]
        );
        await client.query("COMMIT");
        res.status(201).json({ message: "Appointment request sent.", meeting_id: meeting.rows[0].meeting_id });
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

const getAdvisorDashboard = async (req, res) => {
    const advisorId = req.user.id;
    const [profileResult, groupsResult, tasksResult, meetingsResult, availabilityResult] = await Promise.all([
        pool.query(
            `SELECT advisor_id, advisor_name, advisor_surname, advisor_mail
             FROM advisor WHERE advisor_id = $1`,
            [advisorId]
        ),
        pool.query(
            `SELECT g.group_id, g.group_name, p.project_name,
                    COUNT(s.student_id)::int AS member_count
             FROM project_group g
             LEFT JOIN project p ON p.project_id = g.group_project
             LEFT JOIN student s ON s.student_group_id = g.group_id
             WHERE g.group_advisor = $1
             GROUP BY g.group_id, p.project_name
             ORDER BY g.group_name`,
            [advisorId]
        ),
        pool.query(
            `SELECT t.task_id, t.task_name, t.task_description, t.task_due_date, t.task_status,
                    t.task_assigned_group_id, g.group_name,
                    COUNT(DISTINCT sub.submission_id)::int AS submission_count,
                    MAX(sub.uploaded_at) AS last_submission_at
             FROM task t
             LEFT JOIN project_group g ON g.group_id = t.task_assigned_group_id
             LEFT JOIN submission sub ON sub.submission_task_id = t.task_id
             WHERE g.group_advisor = $1 OR t.created_by = $1
             GROUP BY t.task_id, g.group_name
             ORDER BY t.task_due_date NULLS LAST, t.task_id`,
            [advisorId]
        ),
        pool.query(
            `SELECT m.meeting_id, m.meetting_status AS meeting_status,
                    m.meeting_scheduled_at_hour, m.meeting_scheduled_at_date,
                    g.group_name
             FROM meeting m
             LEFT JOIN project_group g ON g.group_id = m.meeting_group
             WHERE m.meeting_advisor = $1
             ORDER BY m.meeting_scheduled_at_date, m.meeting_scheduled_at_hour`,
            [advisorId]
        ),
        pool.query(
            `SELECT availability_id, start_time, end_time, availability_date, is_booked
             FROM advisor_availability
             WHERE availability_advisor_id = $1
             ORDER BY availability_date, start_time`,
            [advisorId]
        )
    ]);

    if (!profileResult.rows[0]) {
        return res.status(404).json({ error: "Advisor account was not found." });
    }

    res.json({
        profile: profileResult.rows[0],
        groups: groupsResult.rows,
        tasks: tasksResult.rows,
        meetings: meetingsResult.rows,
        availability: availabilityResult.rows
    });
};

const getStudentTaskSubmissions = async (req, res) => {
    const taskId = Number(req.params.taskId);
    if (!Number.isInteger(taskId) || taskId < 1) {
        return res.status(400).json({ error: "Choose a valid task." });
    }

    const task = await getStudentTask(taskId, req.user.id);
    if (!task) {
        return res.status(404).json({ error: "That task is not assigned to you or your group." });
    }
    const submissions = await getTaskSubmissions(taskId);
    res.json({ task, submissions });
};

const getAdvisorTaskSubmissions = async (req, res) => {
    const taskId = Number(req.params.taskId);
    if (!Number.isInteger(taskId) || taskId < 1) {
        return res.status(400).json({ error: "Choose a valid task." });
    }

    const task = await getAdvisorTask(taskId, req.user.id);
    if (!task) {
        return res.status(404).json({ error: "That task is not assigned to one of your groups." });
    }
    const submissions = await getTaskSubmissions(taskId);
    res.json({ task, submissions });
};

const uploadStudentTaskSubmission = async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: "Choose a file to submit." });
    }

    const taskId = Number(req.params.taskId);
    if (!Number.isInteger(taskId) || taskId < 1) {
        await removeUploadedFile(req.file.path);
        return res.status(400).json({ error: "Choose a valid task." });
    }

    try {
        const submission = await createStudentSubmission(taskId, req.user.id, req.file.path);
        if (!submission) {
            await removeUploadedFile(req.file.path);
            return res.status(404).json({ error: "That task is not assigned to you or your group." });
        }
        res.status(201).json(submission);
    } catch (error) {
        await removeUploadedFile(req.file.path);
        throw error;
    }
};

const requestAdvisorRevision = async (req, res) => {
    const submissionId = Number(req.params.submissionId);
    const feedbackText = typeof req.body.feedback === "string" ? req.body.feedback.trim() : "";
    if (!Number.isInteger(submissionId) || submissionId < 1 ||
        !feedbackText || feedbackText.length > 2000) {
        return res.status(400).json({ error: "Add revision feedback of up to 2,000 characters." });
    }

    const submission = await requestSubmissionRevision(submissionId, req.user.id, feedbackText);
    if (!submission) {
        return res.status(409).json({ error: "Only the latest submission for one of your tasks can be sent for revision." });
    }
    res.json({ message: "Revision requested.", submission_id: submission.submission_id });
};

const downloadTaskSubmission = async (req, res, next) => {
    const submissionId = Number(req.params.submissionId);
    if (!Number.isInteger(submissionId) || submissionId < 1) {
        return res.status(400).json({ error: "Choose a valid submission." });
    }

    const submission = await getAccessibleSubmissionFile(submissionId, req.user);
    if (!submission) {
        return res.status(404).json({ error: "That submission was not found or is not available to your account." });
    }

    const uploadsDirectory = path.resolve(__dirname, "../uploads");
    const storedPath = path.isAbsolute(submission.file_path)
        ? path.resolve(submission.file_path)
        : path.resolve(__dirname, "../../", submission.file_path);
    const relativePath = path.relative(uploadsDirectory, storedPath);
    if (relativePath === ".." || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
        return res.status(404).json({ error: "The submission file could not be found." });
    }

    res.download(storedPath, path.basename(storedPath), (error) => {
        if (!error) {
            return;
        }
        if (error.code === "ENOENT" && !res.headersSent) {
            return res.status(404).json({ error: "The submission file could not be found." });
        }
        next(error);
    });
};

const createAdvisorTask = async (req, res) => {
    const groupId = Number(req.body.group_id);
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const description = typeof req.body.description === "string" ? req.body.description.trim() : "";
    const dueDate = req.body.due_date || null;

    if (!name || name.length > 60 || description.length > 300 ||
        !Number.isInteger(groupId) || groupId < 1) {
        return res.status(400).json({ error: "Enter a task name and choose one of your groups." });
    }

    const group = await pool.query(
        "SELECT group_id FROM project_group WHERE group_id = $1 AND group_advisor = $2",
        [groupId, req.user.id]
    );
    if (!group.rows[0]) {
        return res.status(403).json({ error: "You can only create tasks for your groups." });
    }

    const task = await pool.query(
        `INSERT INTO task
            (task_name, task_assigned_group_id, task_due_date, task_description, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING task_id, task_name, task_due_date, task_description, task_status`,
        [name, groupId, dueDate, description || null, req.user.id]
    );
    res.status(201).json(task.rows[0]);
};

const updateAdvisorMeeting = async (req, res) => {
    const status = req.body.status;
    if (!["APPROVED", "REJECTED"].includes(status)) {
        return res.status(400).json({ error: "Appointment status must be APPROVED or REJECTED." });
    }

    const result = await pool.query(
        `UPDATE meeting SET meetting_status = $1
         WHERE meeting_id = $2 AND meeting_advisor = $3 AND meetting_status = 'REQUESTED'
         RETURNING meeting_id`,
        [status, req.params.meetingId, req.user.id]
    );
    if (!result.rows[0]) {
        return res.status(404).json({ error: "Pending appointment request was not found." });
    }

    res.json({ message: `Appointment ${status.toLowerCase()}.` });
};

const createAdvisorAvailability = async (req, res) => {
    const { date, start_time: startTime, end_time: endTime } = req.body;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") ||
        !/^\d{2}:\d{2}$/.test(startTime || "") ||
        !/^\d{2}:\d{2}$/.test(endTime || "") ||
        startTime >= endTime) {
        return res.status(400).json({ error: "Enter a valid date and a start time before the end time." });
    }

    const result = await pool.query(
        `INSERT INTO advisor_availability
            (availability_advisor_id, start_time, end_time, availability_date, is_booked)
         VALUES ($1, $2::date + $3::time, $2::date + $4::time, $2::date, false)
         RETURNING availability_id, start_time, end_time, availability_date, is_booked`,
        [req.user.id, date, startTime, endTime]
    );
    res.status(201).json(result.rows[0]);
};

module.exports = {
    getStudentDashboard,
    joinStudentGroup,
    requestStudentMeeting,
    getAdvisorDashboard,
    createAdvisorTask,
    updateAdvisorMeeting,
    createAdvisorAvailability,
    getStudentTaskSubmissions,
    getAdvisorTaskSubmissions,
    uploadStudentTaskSubmission,
    requestAdvisorRevision,
    downloadTaskSubmission
};
