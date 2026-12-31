/** Öffentliche Kennung des Firebase-Projekts, kein Geheimnis. Geschützt wird über Anmeldung und firestore.rules. */
export const firebaseConfig = {
  apiKey: 'AIzaSyDki-tvIKYUksRYRneWDygMYURUek10ZgQ',
  authDomain: 'futter-app-47c26.firebaseapp.com',
  projectId: 'futter-app-47c26',
  storageBucket: 'futter-app-47c26.firebasestorage.app',
  messagingSenderId: '374517398984',
  appId: '1:374517398984:web:523f0665f001eacdee94fd',
};

/** Öffentlicher Web-Push-Schlüssel: Firebase, Projekteinstellungen, Cloud Messaging, Web-Push-Zertifikate. Leer = Push noch nicht eingerichtet. */
export const vapidKey: string = 'BNZdezbKNpEIzpSeMWJ3nw8_OGhm8JEG4J_V-ArJsBgB5HhSv2Cind2hg5xg9uIZEAnZo_zGx_ESzGvwcfMpxCw';
