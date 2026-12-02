"use strict";

const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

initializeApp({ projectId: "nike-store-marvshehe-2026" });

async function main() {
  const email = String(process.argv[2] || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Usage: npm run set-admin -- admin@example.com");
  }

  const account = await getAuth().getUserByEmail(email);
  const claims = { ...account.customClaims, admin: true };
  await getAuth().setCustomUserClaims(account.uid, claims);
  const profileRef = getFirestore().collection("users").doc(account.uid);
  const profile = await profileRef.get();
  const profileData = {
    name: account.displayName || email.split("@")[0],
    email,
    role: "admin",
    isActive: true,
  };
  if (!profile.exists) profileData.createdAt = FieldValue.serverTimestamp();
  await profileRef.set(profileData, { merge: true });

  console.log(`Administrator access granted to ${email}. Sign out and back in to refresh the ID token.`);
}

main().catch((error) => {
  console.error("Could not grant administrator access:", error.message);
  process.exitCode = 1;
});
