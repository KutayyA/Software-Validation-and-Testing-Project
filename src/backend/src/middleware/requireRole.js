const requireRole = (role) => (req, res, next) => {
    if (req.user?.role !== role) {
        return res.status(403).json({ error: "You do not have access to this resource." });
    }

    next();
};

module.exports = requireRole;
