import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyCHMkiQ4pXFJofJA3wy4OHBOZ_tVTB8gxQ",
  authDomain: "water-purifier-app-acffa.firebaseapp.com",
  projectId: "water-purifier-app-acffa",
  storageBucket: "water-purifier-app-acffa.firebasestorage.app",
  messagingSenderId: "502470583544",
  appId: "1:502470583544:web:9039b34000336bd98e870d"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);