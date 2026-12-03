
/* =========================
   NIKE STORE ADMIN FIREBASE
========================= */

const firebaseConfig = {
    apiKey: "AIzaSyCy9qjKqlkXId0ckZ7tpgB7KCVV7OscmbU",
    authDomain: "nike-store-marvshehe-2026.firebaseapp.com",
    projectId: "nike-store-marvshehe-2026",
    storageBucket: "nike-store-marvshehe-2026.firebasestorage.app",
    messagingSenderId: "61230316715",
    appId: "1:61230316715:web:c81bb166cd8aeacd6c0bee"
};

// Initialize Firebase only if it hasn't been initialized
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}

// Connect Firestore
const db = firebase.firestore();

// Connect Firebase Authentication
const auth = firebase.auth();

console.log("Admin Firebase initialized successfully!");
