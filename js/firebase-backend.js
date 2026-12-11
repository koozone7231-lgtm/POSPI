// 주소에 ?emulator 를 붙이면 (localhost 에서만) 로컬 에뮬레이터에 연결한다.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithPopup, signOut, GoogleAuthProvider,
  connectAuthEmulator, setPersistence, browserLocalPersistence, browserSessionPersistence,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import {
  getDatabase, connectDatabaseEmulator, ref, onValue, query, limitToLast, orderByKey, update, push, serverTimestamp, onDisconnect,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-database.js';
import { firebaseConfig, ALLOWED_DOMAIN, ROOT } from './config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
auth.languageCode = 'ko';
const db = getDatabase(app);
if (location.hostname === 'localhost' && new URLSearchParams(location.search).has('emulator')) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9199');
  connectDatabaseEmulator(db, '127.0.0.1', 9100);
}
let offset = 0;
onValue(ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
const at = (path) => ref(db, `${ROOT}/${path}`);

export const backend = {
  mode: 'firebase',
  ts: serverTimestamp(),
  /** 기기 시계가 틀려도 맞는 서버 시각 */
  now: () => Date.now() + offset,

  onAuth(cb) {
    return onAuthStateChanged(auth, (u) => cb(u && {
      uid: u.uid, email: u.email || '', name: u.displayName || '', photo: u.photoURL || '',
    }));
  },

  async signIn({ remember = true } = {}) {
    // 팝업은 클릭 직후에 열려야 하므로 지속성 설정을 기다린 뒤 바로 호출한다.
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account', hd: ALLOWED_DOMAIN });
    await signInWithPopup(auth, provider);
  },

  signOut: () => signOut(auth),

  /** 실시간 구독. 해제 함수를 돌려준다. */
  on(path, cb, { limit, onError } = {}) {
    const target = limit ? query(at(path), orderByKey(), limitToLast(limit)) : at(path);
    return onValue(target, (s) => cb(s.val()), (e) => {
      console.warn(`[구독 중단] ${path}:`, e.code || e.message);
      onError?.(e);
    });
  },

  /** 여러 경로를 한 번에 바꾼다. 하나라도 규칙에 어긋나면 전부 취소된다. */
  update: (changes) => update(ref(db, ROOT), changes),

  newKey: (path) => push(at(path)).key,

  onConnection: (cb) => onValue(ref(db, '.info/connected'), (s) => cb(s.val() === true)),

  setOnDisconnect: (path, value) => onDisconnect(at(path)).set(value),
  cancelOnDisconnect: (path) => onDisconnect(at(path)).cancel(),
};
