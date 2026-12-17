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
    createAdvisorAvailability,
    getStudentTaskSubmissions,
    getAdvisorTaskSubmissions,
    uploadStudentTaskSubmission,
    requestAdvisorRevision,
    downloadTaskSubmission
} = require("../controllers/dashboardController");
const upload = require("../middleware/uploadMiddleware");

const router = express.Router();

router.use(authMiddleware);

router.get("/student", requireRole("STUDENT"), getStudentDashboard);
router.post("/student/group", requireRole("STUDENT"), joinStudentGroup);
router.post("/student/appointments/:availabilityId", requireRole("STUDENT"), requestStudentMeeting);
router.get("/student/tasks/:taskId/submissions", requireRole("STUDENT"), getStudentTaskSubmissions);
router.post("/student/tasks/:taskId/submissions", requireRole("STUDENT"), upload.single("file"), uploadStudentTaskSubmission);

router.get("/advisor", requireRole("ADVISOR"), getAdvisorDashboard);
router.post("/advisor/tasks", requireRole("ADVISOR"), createAdvisorTask);
router.patch("/advisor/appointments/:meetingId", requireRole("ADVISOR"), updateAdvisorMeeting);
router.post("/advisor/availability", requireRole("ADVISOR"), createAdvisorAvailability);
router.get("/advisor/tasks/:taskId/submissions", requireRole("ADVISOR"), getAdvisorTaskSubmissions);
router.patch("/advisor/submissions/:submissionId/revision", requireRole("ADVISOR"), requestAdvisorRevision);

router.get("/submissions/:submissionId/file", downloadTaskSubmission);

module.exports = router;
