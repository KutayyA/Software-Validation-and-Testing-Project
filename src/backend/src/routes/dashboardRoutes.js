const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const requireRole = require("../middleware/requireRole");
const {
    getStudentDashboard,
    joinStudentGroup,
    requestStudentMeeting,
    getAdvisorDashboard,
    createAdvisorTask,
    updateAdvisorMeeting,
    createAdvisorAvailability
} = require("../controllers/dashboardController");

const router = express.Router();

router.use(authMiddleware);

router.get("/student", requireRole("STUDENT"), getStudentDashboard);
router.post("/student/group", requireRole("STUDENT"), joinStudentGroup);
router.post("/student/appointments/:availabilityId", requireRole("STUDENT"), requestStudentMeeting);

router.get("/advisor", requireRole("ADVISOR"), getAdvisorDashboard);
router.post("/advisor/tasks", requireRole("ADVISOR"), createAdvisorTask);
router.patch("/advisor/appointments/:meetingId", requireRole("ADVISOR"), updateAdvisorMeeting);
router.post("/advisor/availability", requireRole("ADVISOR"), createAdvisorAvailability);

module.exports = router;
