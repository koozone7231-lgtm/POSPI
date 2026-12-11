// Firebase 웹 앱 설정. 브라우저에 공개되는 값이며 비밀 키가 아닙니다.
// 데이터 보호는 database.rules.json 의 보안 규칙이 담당합니다.
export const firebaseConfig = {
  apiKey: 'AIzaSyBwLwKQyVd8s9ZCpald5m-oLNEqrLmjNvo',
  authDomain: 'pospi-103.firebaseapp.com',
  databaseURL: 'https://pospi-103-default-rtdb.firebaseio.com',
  projectId: 'pospi-103',
  storageBucket: 'pospi-103.firebasestorage.app',
  messagingSenderId: '250562681175',
  appId: '1:250562681175:web:d4d75e62bfe05ae7d2c612',
};

// 이용을 허용할 이메일 도메인. 바꾸면 database.rules.json 의 이메일 검사도 함께 바꿔야 합니다.
export const ALLOWED_DOMAIN = 'gclass.ice.go.kr';

// 모든 데이터는 이 경로 아래에만 저장합니다. (이전 버전의 users, stocks 등은 건드리지 않음)
export const ROOT = 'pospi';

// 시작 투자금. 바꾸면 database.rules.json 의 accounts 규칙(1000000)도 함께 바꿔야 합니다.
export const DEFAULT_BALANCE = 1000000;
