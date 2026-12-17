require("dotenv").config();


const express = require("express");
const path = require("path");
const app = express();
const pool = require("./db");
const studentRoutes = require("./routes/studentRoutes");
const advisorRoutes = require("./routes/advisorRoutes");
const groupRoutes = require("./routes/groupRoutes");
const projectRoutes = require("./routes/projectRoutes");
const taskRoutes = require("./routes/taskRoutes");
const availabilityRoutes = require("./routes/availabilityRoutes");
const submissionRoutes = require("./routes/submissionRoutes");
const meetingRoutes = require("./routes/meetingRoutes");
const authRoutes = require("./routes/authRoutes");

app.use(express.json());
app.use(express.static(path.join(__dirname, "../../frontend/public")));

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "../../frontend/public/login.html"));
});

app.use("/students", studentRoutes);
app.use("/advisors", advisorRoutes);
app.use("/groups", groupRoutes);
app.use("/projects", projectRoutes);
app.use("/tasks", taskRoutes);
app.use("/availabilities", availabilityRoutes);
app.use("/submissions", submissionRoutes);
app.use("/meetings", meetingRoutes);
app.use("/auth", authRoutes);
app.use("/dashboard", require("./routes/dashboardRoutes"));


app.listen(3000, () => {
    console.log("App Running on port 3000");
});
