
const firebaseConfig = {
  apiKey: "AIzaSyCODljYJ772LSpAu-oIsl2gsKOsTlKRCLQ",
  authDomain: "mannbuns.firebaseapp.com",
  projectId: "mannbuns",
  storageBucket: "mannbuns.firebasestorage.app",
  messagingSenderId: "618115893903",
  appId: "1:618115893903:web:53db0e96b01968f507befa",
  measurementId: "G-0PQkSH7YHNP"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);

// Connect Firestore
const db = firebase.firestore();

// Connect Firebase Authentication
const auth = firebase.auth();

// Wait for an existing user or sign in anonymously
const authReady = new Promise((resolve, reject) => {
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
