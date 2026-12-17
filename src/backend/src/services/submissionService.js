const express = require("express");
const pool = require("../db");

const getAllSubmissions = async() => {
    const result = await pool.query("SELECT * FROM submission");
    return result;
}
const getASubmissionById = async(submission_id) => {
    const result = await pool.query("SELECT * FROM submission WHERE submission_id = $1", [submission_id]);
    return result;
}
const getASubmissionsByGroup = async(group_id) => {
    const result = await pool.query("SELECT * FROM submission WHERE submission_group_id = $1", [group_id]);
    return result.rows[0];
}

const getASubmissionsByTaskId = async(group_id, task_id) => {
    const result = await pool.query("SELECT * FROM submission WHERE submission_group_id = $1 AND submission_task_id = $2", [group_id, task_id]);
    return result.rows[0];
}

const createASubmission = async(submission_data) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query("INSERT INTO submission (submission_task_id, submission_group_id, file_path, submission_status, uploaded_by, version_no)" +
            "VALUES($1, $2, $3, $4, $5, $6) RETURNING *", [submission_data.task, submission_data.group, submission_data.file_path, submission_data.status, submission_data.uploaded_by, submission_data.version_no]);
        if (result.rows[0]?.submission_task_id) {
            await client.query("UPDATE task SET task_status = 'FINISHED' WHERE task_id = $1", [result.rows[0].submission_task_id]);
        }
        await client.query("COMMIT");
        return result.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

const editASubmission = async(new_submission_data, submission_id) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const old_data = await client.query("SELECT * FROM submission WHERE submission_id = $1 ORDER BY version_no DESC LIMIT 1 FOR UPDATE", [submission_id]);
        const latestSubmission = old_data.rows[0];
        const newVersion = latestSubmission.version_no + 1;
        const result = await client.query("INSERT INTO submission (submission_task_id, submission_group_id, file_path, submission_status, uploaded_by, version_no)" +
            "VALUES($1, $2, $3, $4, $5, $6) RETURNING *",
            [latestSubmission.submission_task_id,
             latestSubmission.submission_group_id,
             new_submission_data.file_path,
             "PENDING",
             latestSubmission.uploaded_by,
             newVersion]);
        if (result.rows[0]?.submission_task_id) {
            await client.query("UPDATE task SET task_status = 'FINISHED' WHERE task_id = $1", [result.rows[0].submission_task_id]);
        }
        await client.query("COMMIT");
        return result.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
//submissions can't be deleted as to the requirements that we need to store old submissions
const updateASubmissionStatus = async(submission_id, submission_data) => {
    const result = await pool.query("UPDATE submission SET submission_status = $1 WHERE submission_id = $2", [submission_data.status, submission_id]);
    return result.rows[0];
}
module.exports = {
    getASubmissionsByGroup,
    getASubmissionsByTaskId,
    getASubmissionById,
    getAllSubmissions,
    createASubmission,
    editASubmission,
    updateASubmissionStatus
}