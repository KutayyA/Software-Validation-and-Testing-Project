const role = document.body.dataset.role;
const token = localStorage.getItem("projecthub_token");
const loginPath = "/login.html";
const expectedPath = role === "STUDENT" ? "/student.html" : "/advisor.html";

function decodeTokenPayload(value) {
  try {
    const encoded = value.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")));
  } catch {
    return null;
  }
}

const tokenPayload = token ? decodeTokenPayload(token) : null;
if (!token || !tokenPayload || tokenPayload.role !== role) {
  window.location.replace(tokenPayload?.role === "STUDENT" ? "/student.html" : tokenPayload?.role === "ADVISOR" ? "/advisor.html" : loginPath);
}

const content = document.querySelector("#viewContent");
const title = document.querySelector("#pageTitle");
let dashboardData;
let currentView = role === "STUDENT" ? "tasks" : "groups";
let notice = "";
let noticeType = "success";

const titles = {
  tasks: "My tasks",
  appointments: "Appointments",
  group: "My group",
  groups: "Groups & tasks",
  availability: "Available times"
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function formatDate(value) {
  if (!value) return "No due date";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

function formatTime(value) {
  if (!value) return "Time not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function displayName(profile) {
  return `${profile?.student_name || profile?.advisor_name || ""} ${profile?.student_surname || profile?.advisor_surname || ""}`.trim() || "User";
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

function setNotice(text, type = "success") {
  notice = text;
  noticeType = type;
}

function noticeMarkup() {
  return notice ? `<div class="notice ${noticeType}" role="status">${escapeHtml(notice)}</div>` : "";
}

function taskMarkup(task) {
  const status = String(task.task_status || "TO_DO").replaceAll("_", " ");
  return `<article class="list-card task-card">
    <span class="task-check" aria-hidden="true"></span>
    <div class="list-main"><h3>${escapeHtml(task.task_name)}</h3><p>${escapeHtml(task.task_description || "No description provided.")}</p></div>
    <div class="list-meta"><span class="status-pill ${escapeHtml(String(task.task_status || "TO_DO").toLowerCase())}">${escapeHtml(status)}</span><small>Due ${formatDate(task.task_due_date)}</small></div>
  </article>`;
}

function renderStudentTasks() {
  const tasks = dashboardData.tasks || [];
  return `<div class="section-heading"><div><p class="section-kicker">STAY ON TRACK</p><h2>Your tasks</h2><p>Tasks assigned to you or your group.</p></div><span class="count-badge">${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}</span></div>
    ${noticeMarkup()}
    ${tasks.length ? `<div class="card-list">${tasks.map(taskMarkup).join("")}</div>` : `<div class="empty-state"><span class="empty-icon">✓</span><h3>Nothing on your list yet</h3><p>When your advisor assigns a task, it will show up here.</p></div>`}`;
}

function renderStudentAppointments() {
  const meetings = dashboardData.meetings || [];
  const slots = dashboardData.availableTimes || [];
  return `<div class="section-heading"><div><p class="section-kicker">MEET WITH YOUR ADVISOR</p><h2>Appointments</h2><p>Review your group's requests or choose an available time.</p></div></div>
    ${noticeMarkup()}
    ${!(dashboardData.profile.group_id) ? `<div class="notice info">Join a group before requesting an appointment.</div>` : ""}
    <div class="subsection"><h3>Your appointments</h3>
      ${meetings.length ? `<div class="card-list">${meetings.map((meeting) => `<article class="list-card appointment-card"><div class="appointment-date"><strong>${formatDate(meeting.meeting_scheduled_at_date)}</strong><small>${formatTime(meeting.meeting_scheduled_at_hour)}</small></div><div class="list-main"><h3>${escapeHtml(`${meeting.advisor_name || ""} ${meeting.advisor_surname || ""}`.trim() || "Advisor")}</h3><p>Advisor appointment</p></div><span class="status-pill ${escapeHtml(String(meeting.meeting_status).toLowerCase())}">${escapeHtml(String(meeting.meeting_status).replaceAll("_", " "))}</span></article>`).join("")}</div>` : `<div class="empty-inline">No appointments yet.</div>`}
    </div>
    <div class="subsection"><h3>Available appointment times</h3>
      ${slots.length ? `<div class="card-list">${slots.map((slot) => `<article class="list-card slot-card"><div class="appointment-date"><strong>${formatDate(slot.availability_date)}</strong><small>${formatTime(slot.start_time)} – ${formatTime(slot.end_time)}</small></div><div class="list-main"><h3>${escapeHtml(`${slot.advisor_name} ${slot.advisor_surname}`)}</h3><p>Available with your advisor</p></div><button class="button button-secondary" type="button" data-action="book-slot" data-id="${Number(slot.availability_id)}" ${dashboardData.profile.group_id ? "" : "disabled"}>Request</button></article>`).join("")}</div>` : `<div class="empty-inline">There are no upcoming times available right now.</div>`}
    </div>`;
}

function renderStudentGroup() {
  const profile = dashboardData.profile;
  const group = profile.group_id;
  const groups = dashboardData.groups || [];

  if (!group) {
    return `<div class="section-heading"><div><p class="section-kicker">FIND YOUR TEAM</p><h2>Join a group</h2><p>Choose a project group to see shared tasks and request advisor appointments.</p></div></div>
      ${noticeMarkup()}
      ${groups.length ? `<form class="form-card" id="joinGroupForm"><label for="groupSelect">Available groups</label><div class="form-row"><select id="groupSelect" name="group_id" required><option value="">Select a group</option>${groups.map((item) => `<option value="${Number(item.group_id)}">${escapeHtml(item.group_name)}${item.project_name ? ` — ${escapeHtml(item.project_name)}` : ""}</option>`).join("")}</select><button class="button button-primary" type="submit">Join group</button></div></form>` : `<div class="empty-state"><span class="empty-icon">◇</span><h3>No groups available</h3><p>Ask your advisor to create a group before joining.</p></div>`}`;
  }

  const members = dashboardData.groupMembers || [];
  return `<div class="section-heading"><div><p class="section-kicker">YOUR TEAM</p><h2>${escapeHtml(profile.group_name)}</h2><p>${escapeHtml(profile.project_name || "Project not assigned")}</p></div><span class="count-badge">${members.length} ${members.length === 1 ? "member" : "members"}</span></div>
    ${noticeMarkup()}
    <div class="detail-grid">
      <article class="detail-card"><span class="detail-label">Advisor</span><h3>${escapeHtml(`${profile.advisor_name || ""} ${profile.advisor_surname || ""}`.trim() || "Not assigned")}</h3><p>Your group's project advisor</p></article>
      <article class="detail-card"><span class="detail-label">Project</span><h3>${escapeHtml(profile.project_name || "Not assigned")}</h3><p>Current group project</p></article>
    </div>
    <div class="subsection"><h3>Group members</h3><div class="member-list">${members.map((member) => `<div class="member-row"><span class="member-avatar">${escapeHtml((member.student_name || "?").slice(0, 1).toUpperCase())}</span><span><strong>${escapeHtml(`${member.student_name} ${member.student_surname}`)}</strong><small>Student</small></span></div>`).join("") || `<div class="empty-inline">No other group members yet.</div>`}</div></div>`;
}

function renderAdvisorGroups() {
  const groups = dashboardData.groups || [];
  return `<div class="section-heading"><div><p class="section-kicker">TEAM MANAGEMENT</p><h2>Your groups</h2><p>Assign tasks to the groups you advise.</p></div><span class="count-badge">${groups.length} ${groups.length === 1 ? "group" : "groups"}</span></div>
    ${noticeMarkup()}
    ${groups.length ? `<div class="group-grid">${groups.map((group) => `<article class="group-card"><div class="group-card-top"><span class="group-symbol">◇</span><span class="member-count">${Number(group.member_count)} members</span></div><h3>${escapeHtml(group.group_name)}</h3><p>${escapeHtml(group.project_name || "No project assigned")}</p></article>`).join("")}</div>
      <div class="subsection"><h3>Assign a task</h3><form class="form-card" id="createTaskForm">
        <div class="form-grid"><div class="field"><label for="taskName">Task name</label><input id="taskName" name="name" maxlength="60" placeholder="e.g. Prepare test plan" required /></div>
        <div class="field"><label for="taskGroup">Group</label><select id="taskGroup" name="group_id" required><option value="">Select a group</option>${groups.map((group) => `<option value="${Number(group.group_id)}">${escapeHtml(group.group_name)}</option>`).join("")}</select></div>
        <div class="field"><label for="taskDueDate">Due date</label><input id="taskDueDate" name="due_date" type="date" /></div>
        <div class="field field-wide"><label for="taskDescription">Description</label><textarea id="taskDescription" name="description" rows="3" maxlength="300" placeholder="Add helpful details for the group"></textarea></div></div>
        <button class="button button-primary" type="submit">Assign task</button></form></div>`
      : `<div class="empty-state"><span class="empty-icon">◇</span><h3>No groups assigned</h3><p>Groups assigned to you will appear here.</p></div>`}`;
}

function renderAdvisorAppointments() {
  const meetings = dashboardData.meetings || [];
  return `<div class="section-heading"><div><p class="section-kicker">SCHEDULE</p><h2>Appointments</h2><p>Review requests from your groups and manage their status.</p></div><span class="count-badge">${meetings.filter((meeting) => meeting.meeting_status === "REQUESTED").length} pending</span></div>
    ${noticeMarkup()}
    ${meetings.length ? `<div class="card-list">${meetings.map((meeting) => `<article class="list-card appointment-card"><div class="appointment-date"><strong>${formatDate(meeting.meeting_scheduled_at_date)}</strong><small>${formatTime(meeting.meeting_scheduled_at_hour)}</small></div><div class="list-main"><h3>${escapeHtml(meeting.group_name || "Group")}</h3><p>Appointment request</p></div><span class="status-pill ${escapeHtml(String(meeting.meeting_status).toLowerCase())}">${escapeHtml(String(meeting.meeting_status).replaceAll("_", " "))}</span>${meeting.meeting_status === "REQUESTED" ? `<div class="action-group"><button class="button button-primary button-small" type="button" data-action="meeting-status" data-status="APPROVED" data-id="${Number(meeting.meeting_id)}">Accept</button><button class="button button-danger button-small" type="button" data-action="meeting-status" data-status="REJECTED" data-id="${Number(meeting.meeting_id)}">Reject</button></div>` : ""}</article>`).join("")}</div>` : `<div class="empty-state"><span class="empty-icon">◷</span><h3>No appointments yet</h3><p>Requests from your groups will appear here.</p></div>`}`;
}

function renderAdvisorAvailability() {
  const availability = dashboardData.availability || [];
  return `<div class="section-heading"><div><p class="section-kicker">YOUR CALENDAR</p><h2>Available times</h2><p>Publish times that your student groups can request.</p></div></div>
    ${noticeMarkup()}
    <form class="form-card availability-form" id="availabilityForm"><h3>Make time available</h3><div class="form-grid">
      <div class="field"><label for="availabilityDate">Date</label><input id="availabilityDate" name="date" type="date" required /></div>
      <div class="field"><label for="availabilityStart">Start time</label><input id="availabilityStart" name="start_time" type="time" required /></div>
      <div class="field"><label for="availabilityEnd">End time</label><input id="availabilityEnd" name="end_time" type="time" required /></div>
    </div><button class="button button-primary" type="submit">Add available time</button></form>
    <div class="subsection"><h3>Your published times</h3>
      ${availability.length ? `<div class="card-list">${availability.map((slot) => `<article class="list-card slot-card"><div class="appointment-date"><strong>${formatDate(slot.availability_date)}</strong><small>${formatTime(slot.start_time)} – ${formatTime(slot.end_time)}</small></div><div class="list-main"><h3>${slot.is_booked ? "Booked" : "Available"}</h3><p>${slot.is_booked ? "This time has been requested." : "Open for student requests."}</p></div><span class="status-pill ${slot.is_booked ? "approved" : "to_do"}">${slot.is_booked ? "BOOKED" : "OPEN"}</span></article>`).join("")}</div>` : `<div class="empty-inline">You have not published any times.</div>`}
    </div>`;
}

function render() {
  title.textContent = titles[currentView];
  document.querySelectorAll(".nav-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === currentView);
  });
  if (!dashboardData) return;
  content.innerHTML = role === "STUDENT"
    ? ({ tasks: renderStudentTasks, appointments: renderStudentAppointments, group: renderStudentGroup }[currentView]())
    : ({ groups: renderAdvisorGroups, appointments: renderAdvisorAppointments, availability: renderAdvisorAvailability }[currentView]());
}

async function refreshDashboard() {
  dashboardData = await api(`/dashboard/${role.toLowerCase()}`);
  const name = displayName(dashboardData.profile);
  document.querySelector("#userName").textContent = name;
  document.querySelector("#userAvatar").textContent = name.slice(0, 1).toUpperCase();
  document.querySelector("#topGreeting").textContent = `Welcome, ${name.split(" ")[0]}`;
  render();
}

document.querySelectorAll(".nav-button").forEach((button) => {
  button.addEventListener("click", () => {
    currentView = button.dataset.view;
    setNotice("");
    render();
  });
});

document.addEventListener("click", async (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const action = actionButton.dataset.action;

  if (action === "logout") {
    localStorage.removeItem("projecthub_token");
    window.location.assign(loginPath);
    return;
  }

  actionButton.disabled = true;
  try {
    if (action === "book-slot") {
      await api(`/dashboard/student/appointments/${actionButton.dataset.id}`, { method: "POST" });
      setNotice("Appointment request sent.");
    } else if (action === "meeting-status") {
      await api(`/dashboard/advisor/appointments/${actionButton.dataset.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: actionButton.dataset.status })
      });
      setNotice(`Appointment ${actionButton.dataset.status.toLowerCase()}.`);
    }
    await refreshDashboard();
  } catch (error) {
    setNotice(error.message, "error");
    render();
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!["joinGroupForm", "createTaskForm", "availabilityForm"].includes(form.id)) return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form).entries());

  try {
    if (form.id === "joinGroupForm") {
      await api("/dashboard/student/group", { method: "POST", body: JSON.stringify({ group_id: values.group_id }) });
      currentView = "group";
      setNotice("You joined the group.");
    } else if (form.id === "createTaskForm") {
      await api("/dashboard/advisor/tasks", { method: "POST", body: JSON.stringify(values) });
      setNotice("Task assigned to the group.");
    } else {
      await api("/dashboard/advisor/availability", { method: "POST", body: JSON.stringify(values) });
      setNotice("Available time added to your calendar.");
    }
    await refreshDashboard();
  } catch (error) {
    setNotice(error.message, "error");
    render();
  }
});

if (token && tokenPayload?.role === role) {
  refreshDashboard().catch((error) => {
    content.innerHTML = `<div class="notice error">${escapeHtml(error.message)}</div>`;
  });
}
