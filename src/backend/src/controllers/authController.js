const pool = require("../db");
const { loginUser } = require("../services/authService");

const login = async(req, res) => {
    try {
        const token = await loginUser(req.body);
        res.json({token});
    } catch (err) {
        const status = err.statusCode || 401;
        res.status(status).json({ error: err.message });
    }
}

module.exports = {
    login
}