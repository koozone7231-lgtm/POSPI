# POSPI

https://koozone7231-lgtm.github.io/POSPI/

학급 스타트업에 투자하는 실시간 모의 주식 시장입니다. 빌드 과정이 없는 정적 웹 앱이고, 로그인과 데이터는 Firebase(Authentication, Realtime Database)를 사용합니다.

## 실행

```bash
npm run dev
```

- http://localhost:5180 실제 Firebase에 연결
- http://localhost:5180/?demo 예시 데이터로 체험 (저장되지 않음)

## 처음 설정

1. **Google 로그인 켜기**: Firebase 콘솔, Authentication, 로그인 방법에서 Google을 사용 설정합니다.
2. **보안 규칙 배포**: 배포 전에는 앱이 데이터를 읽을 수 없습니다. 이 명령은 프로젝트의 Realtime Database 규칙 전체를 `database.rules.json`으로 바꿉니다.
   ```bash
   npm run deploy:rules
   ```
3. **관리자 등록**: 선생님 계정으로 한 번 로그인해 화면에 나오는 UID를 복사합니다. Firebase 콘솔의 Realtime Database에 `pospi/admins/<UID>` 값을 `true`(boolean)로 추가합니다. 관리자 목록은 앱에서 바꿀 수 없습니다.
4. **종목 등록**: 관리자 화면의 종목 탭에서 예시 9종을 추가하거나 직접 상장합니다.
5. **웹에 올리기**: `index.html`, `favicon.svg`, `css/`, `js/`를 정적 호스팅에 올리고, 그 도메인을 Authentication 설정의 승인된 도메인에 추가합니다.

## 로그인 흐름

학생은 학교 Google 계정으로 로그인해 학번과 이름을 적어 가입을 신청합니다. 선생님이 승인하면 시작 투자금을 받고 시장에 들어갑니다. 허용 도메인은 `js/config.js`의 `ALLOWED_DOMAIN`과 `database.rules.json`의 `joinRequests` 규칙, 두 곳에서 같이 바꿉니다.

## 데이터 구조

모든 데이터는 `pospi/` 아래에 있습니다.

| 경로 | 내용 | 읽기 | 쓰기 |
|---|---|---|---|
| `admins` | 관리자 UID | 본인 | 콘솔에서만 |
| `accounts` | 닉네임, 잔액, 보유 주식 | 가입자 | 관리자, 본인의 유효한 거래 |
| `profiles` | 이름, 학번, 이메일 | 본인, 관리자 | 관리자 |
| `joinRequests`, `nicknameRequests` | 승인 대기 신청 | 본인, 관리자 | 본인, 관리자 |
| `transactions` | 거래 내역 | 본인, 관리자 | 거래와 함께만 추가 |
| `stocks`, `history` | 종목, 주가 기록 | 가입자 | 관리자, 거래에 따른 변동 |
| `settings`, `news`, `ceo` | 시장 설정, 소식, 경영 모드 | 가입자 | 관리자 (경영 카드는 배정된 CEO) |

거래 한 건은 잔액, 보유 주식, 거래 내역, 주가를 한 번에 바꿉니다. 보안 규칙이 현재 주가, 잔액, 수량, 수수료, 주가 변동 폭을 서버에서 다시 계산해 맞지 않으면 전부 거부합니다.

## 테스트

```bash
npm install
npm test
```

Realtime Database 에뮬레이터에서 보안 규칙을 검사합니다. Firebase CLI와 Java가 필요합니다.
