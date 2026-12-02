import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  setDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  connectStorageEmulator,
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { checkoutConfig, firebaseConfig } from "./firebase-config.js";

const useEmulators = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const configurationIncomplete =
  !useEmulators && Object.values(firebaseConfig).some(
    (value) => typeof value !== "string" || value.startsWith("YOUR_") || !value
  );

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
if (useEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectStorageEmulator(storage, "127.0.0.1", 9199);
}
export const firebaseAuth = {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
};
export const firestore = { doc, getDoc, setDoc, serverTimestamp };
export const storageFiles = { ref, uploadBytes, getDownloadURL };

window.firebaseGetProducts = async () => {
  const result = await getDocs(query(collection(db, "products"), orderBy("sortOrder")));
  return result.docs.map((snapshot) => {
    const product = snapshot.data();
    return {
      id: snapshot.id,
      sortOrder: Number(product.sortOrder || 0),
      name: product.name,
      price: Number(product.price),
      category: product.category,
      status: product.status || "",
      stockStatus: product.stockStatus || "in_stock",
      image: product.image || "",
      description: product.description || "",
    };
  });
};

window.firebaseAuthHeaders = async () => {
  const user = auth.currentUser;
  if (!user) return { Accept: "application/json" };
  return {
    Accept: "application/json",
    Authorization: `Bearer ${await user.getIdToken()}`,
  };
};
window.firebaseCheckoutApiBase = useEmulators
  ? "http://127.0.0.1:8787"
  : checkoutConfig.apiUrl.trim();
window.firebaseApiBase = useEmulators
  ? `http://127.0.0.1:5001/${firebaseConfig.projectId}/asia-southeast1/api`
  : `https://asia-southeast1-${firebaseConfig.projectId}.cloudfunctions.net/api`;
window.firebaseConfigurationError = configurationIncomplete
  ? "Complete the Firebase web app settings in js/firebase-config.js first."
  : "";
window.dispatchEvent(new Event("firebase:ready"));
