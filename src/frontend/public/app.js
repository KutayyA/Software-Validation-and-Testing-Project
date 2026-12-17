const form = document.querySelector("#loginForm");
const email = document.querySelector("#email");
const password = document.querySelector("#password");
const message = document.querySelector("#formMessage");
const submitButton = document.querySelector(".submit-button");
const passwordToggle = document.querySelector(".password-toggle");

passwordToggle.addEventListener("click", () => {
  const showing = password.type === "text";
  password.type = showing ? "password" : "text";
  passwordToggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
});

function setMessage(text, isSuccess = false) {
  message.textContent = text;
  message.classList.toggle("success", isSuccess);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage("");

  email.removeAttribute("aria-invalid");
  password.removeAttribute("aria-invalid");

  if (!email.value.trim()) {
    email.setAttribute("aria-invalid", "true");
    setMessage("Please enter your email address.");
    email.focus();
    return;
  }

  if (!password.value) {
    password.setAttribute("aria-invalid", "true");
    setMessage("Please enter your password.");
    password.focus();
    return;
  }

  localStorage.removeItem("projecthub_token");
  submitButton.disabled = true;
  submitButton.querySelector("span").textContent = "Signing in…";

  try {
    const response = await fetch("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mail: email.value.trim(), password: password.value })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "The email or password is incorrect.");
    }

    if (typeof data.token !== "string") {
      throw new Error("The server returned an invalid sign-in response.");
    }

    const encodedPayload = data.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(encodedPayload.padEnd(Math.ceil(encodedPayload.length / 4) * 4, "=")));
    const destination = payload.role === "STUDENT"
      ? "/student.html"
      : payload.role === "ADVISOR"
        ? "/advisor.html"
        : null;

    if (!destination) {
      throw new Error("This account does not have a supported role.");
    }

    localStorage.setItem("projecthub_token", data.token);
    window.location.assign(destination);
  } catch (error) {
    setMessage(error.message || "Unable to sign in. Please try again.");
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector("span").textContent = "Sign in";
  }
});

document.querySelector("#forgotPassword").addEventListener("click", (event) => {
  event.preventDefault();
  setMessage("Please contact your administrator to reset your password.");
});
