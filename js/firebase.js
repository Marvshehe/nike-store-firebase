
const firebaseConfig = {
  apiKey: "AIzaSyCy9qjKqlkXId0ckZ7tpgB7KCVV7OscmbU",
  authDomain: "nike-store-marvshehe-2026.firebaseapp.com",
  projectId: "nike-store-marvshehe-2026",
  storageBucket: "nike-store-marvshehe-2026.firebasestorage.app",
  messagingSenderId: "61230316715",
  appId: "1:61230316715:web:c81bb166cd8aeacd6c0bee"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);

// Connect Firestore
const db = firebase.firestore();

// Connect Firebase Authentication
const auth = firebase.auth();

// Wait for an existing user or sign in anonymously
window.authReady = new Promise((resolve, reject) => {
  const unsubscribe = auth.onAuthStateChanged((user) => {
    unsubscribe();

    if (user) {
      resolve(user);
    } else {
      auth.signInAnonymously()
        .then((credential) => {
          resolve(credential.user);
        })
        .catch((error) => {
          console.error("Anonymous authentication failed:", error);
          reject(error);
        });
    }
  });
});

console.log("Firebase initialized successfully!");
