
/* =========================
   MANNBUNS ADMIN FIREBASE
========================= */

const firebaseConfig = {
    apiKey: "AIzaSyCODljYJ772LSpAu-oIsl2gsKOsTlKRCLQ",
    authDomain: "mannbuns.firebaseapp.com",
    projectId: "mannbuns",
    storageBucket: "mannbuns.firebasestorage.app",
    messagingSenderId: "618115893903",
    appId: "1:618115893903:web:53db0e96b01968f507befa",
    measurementId: "G-0PQkSH7YHNP"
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
