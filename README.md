# POSPI103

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
3. **관리자 등록**: 선생님의 학교 계정으로 한 번 로그인한 뒤 Firebase 콘솔의 Authentication 사용자 목록에서 UID를 복사합니다. 콘솔의 Realtime Database에 `pospi/admins/<UID>` 값을 `true`(boolean)로 추가합니다. 관리자 목록은 앱에서 바꿀 수 없습니다.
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
| `blocked` | 차단한 계정 | 본인, 관리자 | 관리자 |
| `joinRequests`, `nicknameRequests` | 승인 대기 신청 | 본인, 관리자 | 본인, 관리자 |
| `transactions` | 거래 내역 | 본인, 관리자 | 거래와 함께만 추가 |
| `stocks`, `history`, `ticks` | 종목, 주가 기록 | 가입자 | 관리자, 거래에 따른 변동 |
| `settings`, `news` | 시장 설정, 소식 | 가입자 | 관리자 |
| `ceo/board`, `ceo/results` | 임원진, 날짜별 경영 결과 | 가입자 | 관리자 (결과는 기업마다 하루 한 번) |
| `ceo/votes` | 오늘의 투표 | 같은 회사 임원, 관리자 | 임원 본인의 오늘 표 |

`@gclass.ice.go.kr` 계정이 아니면 위 데이터를 전혀 읽거나 쓸 수 없습니다.

## 실시간 변동

시장이 열려 있고 가입자가 한 명이라도 접속해 있으면 10초마다 모든 주가가 움직입니다. 접속한 사람 중 한 명의 브라우저가 계산하고, 보안 규칙이 같은 식(`priceAfterTick`)으로 검사합니다. 아무도 없으면 멈춥니다. 관리자 화면에서 끌 수 있습니다.

## 경영 모드

- 관리자가 기업마다 임원을 여러 명 임명합니다. 처음 임명된 학생은 그 회사 주식 10주를 받습니다.
- 날마다 기업별로 카드 3장이 나오고(한국 시각 자정에 교체), 임원이 한 표씩 투표합니다.
- 관리자가 집계하면 최다 득표 카드가 실행됩니다. 성공하거나 실패하며 주가, 자본금, 평가 점수가 바뀝니다.
- 기업 평가는 기술력, 브랜드, 직원 만족, 사회 신뢰, 재무(자본금으로 계산) 다섯 방면입니다. 종합 점수에 따라 경영 결과마다 주가가 최대 6% 더 오르거나 내리고, 실시간 변동에도 조금 영향을 줍니다.
- 시작 값은 기업 자본금 100만 원, 학생 투자금 100만 원, 상장가 5,000원입니다.
- 집계하지 않은 투표는 다음 날 이후 관리자가 접속할 때 실행됩니다.
- 카드의 비용, 확률, 변동 폭은 `js/company.js`의 `CARDS`, 평가 반영 폭은 `evaluate`에서 고칩니다.

거래 한 건은 잔액, 보유 주식, 거래 내역, 주가를 한 번에 바꿉니다. 보안 규칙이 현재 주가, 잔액, 수량, 수수료, 주가 변동 폭을 서버에서 다시 계산해 맞지 않으면 전부 거부합니다. 주가는 1주마다 `perShare`(시작가의 %)만큼 움직이고, 움직인 값으로 1주씩 체결한 합계가 거래 금액입니다. 그래서 나눠 거래하거나 사고팔기를 반복해도 돈이 늘지 않습니다. 식을 바꿀 때는 `js/market.js`의 `execute`와 `database.rules.json`의 `accounts` 규칙을 함께 바꿔야 합니다.

## 테스트

```bash
npm install
npm test
```

Realtime Database 에뮬레이터에서 보안 규칙을 검사합니다. Firebase CLI와 Java가 필요합니다.
