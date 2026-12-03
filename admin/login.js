
/* =========================
   NIKE FLUX ADMIN LOGIN
========================= */

const adminLoginForm = document.getElementById("adminLoginForm");
const loginMessage = document.getElementById("loginMessage");
const loginButton = document.getElementById("loginButton");

adminLoginForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    loginMessage.textContent = "";
    loginMessage.style.color = "";

    loginButton.disabled = true;
    loginButton.textContent = "Signing in...";

    try {
        // Sign in using Firebase Email/Password Authentication
        const userCredential = await auth.signInWithEmailAndPassword(
            email,
            password
        );

        console.log("Admin login successful:", userCredential.user.email);

        loginMessage.textContent = "Login successful! Redirecting...";
        loginMessage.style.color = "#4ade80";

        // Redirect to the admin dashboard
        window.location.href = "dashboard.html";

    } catch (error) {
        console.error("Admin login error:", error);

        if (error.code === "auth/invalid-credential") {
            loginMessage.textContent = "Incorrect email or password.";
        } else if (error.code === "auth/invalid-email") {
            loginMessage.textContent = "Please enter a valid email address.";
        } else if (error.code === "auth/too-many-requests") {
            loginMessage.textContent = "Too many attempts. Please try again later.";
        } else {
            loginMessage.textContent = "Login failed. " + error.message;
        }

        loginMessage.style.color = "#ff6b6b";

        loginButton.disabled = false;
        loginButton.textContent = "Sign In";
    }
});

console.log("Admin login script loaded!");
