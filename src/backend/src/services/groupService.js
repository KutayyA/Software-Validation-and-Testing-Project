const express = require("express");
const pool = require("../db");

const MAX_GROUPS_PER_ADVISOR = 5;

class AdvisorCapacityFullError extends Error {
    constructor(message = "No advisor is available for another group.") {
        super(message);
        this.name = "AdvisorCapacityFullError";
        this.statusCode = 409;
    }
}

const lockAdvisorAssignments = async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(72841, 1)");
    await client.query("SELECT advisor_id FROM advisor ORDER BY advisor_id FOR UPDATE");
}

const getAllGroups = async () => {
    const result = await pool.query("SELECT * FROM project_group");
    return result;
}
const getAGroupById = async (group_id) => {
    const result = await pool.query("SELECT * FROM project_group WHERE group_id = $1", [group_id]);
    return result.rows[0];
}
const getAGroupByName = async (group_name) => {
    const result = await pool.query("SELECT * FROM project_group WHERE group_name = $1", [group_name]);
    return result.rows[0];
}
const getStudentsOfAGroup = async(group_id) => {
    const result = pool.query("SELECT * FROM student WHERE student_group_id = $1", [group_id]);
    return result;
}
const getProjectsOfAGroup = async(project_id) => {
    const result = pool.query("SELECT p.* FROM project p JOIN project_group pg ON p.project_id = $1", [project_id]);
    return result;
}
const getAdvisorOfAGroup = async(advisor_id) => {
    const result = pool.query("SELECT a.* FROM advisor a JOIN project_group pg ON a.advisor_id = $1", [advisor_id]);
    return result;
}

//for now, no frontend exists so the way to add a group is to use:
/*

-ON LINUX-
    curl -X {method}<-(POST(create) or PUT(edit)) http://(domain name or ip address):3000/groups -H "Content-Type: application/json" -d '{
        "name":"group 1",
        "group_project":{project_id}
    }'
*/

/*
-ON WINDOWS-
    Invoke-RestMethod `
        -Method {method} ` method is either POST(create) or PUT(edit)
        -Uri "http://cachyos-pc:3000/groups" `
        -ContentType "application/json" `
        -Body '{
            "name":"group 1",
            "group_project":{project_id}
        }'
*/
const createAGroup = async (group_data) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await lockAdvisorAssignments(client);
        const advisor = await client.query(
            `SELECT a.advisor_id
             FROM advisor a
             LEFT JOIN project_group g ON g.group_advisor = a.advisor_id
             GROUP BY a.advisor_id
             HAVING COUNT(g.group_id) < $1
             ORDER BY COUNT(g.group_id), a.advisor_id
             LIMIT 1`,
            [MAX_GROUPS_PER_ADVISOR]
        );
        if (!advisor.rows[0]) {
            throw new AdvisorCapacityFullError();
        }

        const result = await client.query(
            "INSERT INTO project_group (group_name, group_advisor, group_project) VALUES ($1, $2, $3) RETURNING *",
            [group_data.name, advisor.rows[0].advisor_id, group_data.project]
        );
        await client.query("COMMIT");
        return result.rows[0];
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}
const editAGroup = async(group_data, group_id) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await lockAdvisorAssignments(client);
        const assignedGroups = await client.query(
            "SELECT COUNT(*) FROM project_group WHERE group_advisor = $1 AND group_id <> $2",
            [group_data.advisor, group_id]
        );
        if (Number(assignedGroups.rows[0].count) >= MAX_GROUPS_PER_ADVISOR) {
            throw new AdvisorCapacityFullError("That advisor already has the maximum number of groups.");
        }

        const result = await client.query(
            "UPDATE project_group SET group_name = $1, group_advisor = $2, group_project = $3 WHERE group_id = $4 RETURNING *",
            [group_data.name, group_data.advisor, group_data.project, group_id]
        );
        await client.query("COMMIT");
        return result.rows[0];
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}
//for now, no frontend exists so deleting is as follows:
/*
-ON LINUX-
    curl -X DELETE http://(domain name or ip address)/groups/{id}
*/
/*
-ON WINDOWS-
    Invoke-RestMethod `
        -Method DELETE `
        -Uri "http://(domain name or ip address)/groups/{id}"
*/
const deleteAGroup =  async(group_id) => {
    const result = await pool.query("DELETE FROM project_group WHERE group_id = $1 RETURNING * ", [group_id]);
    return result.rows[0];
}
module.exports = {
    getAllGroups,
    getAGroupById,
    getAGroupByName,
    createAGroup,
    editAGroup,
    deleteAGroup,
    getStudentsOfAGroup,
    getProjectsOfAGroup,
    getAdvisorOfAGroup
};