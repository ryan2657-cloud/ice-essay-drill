# HANDOFF — ice-essay-drill

## 1. 목표 및 현재 상태
- 내연기관 기말고사(상단 그래프·선도 제시 + 손풀기 유도 + 10분+ 장문 서술) 대비 로컬 웹앱(`C:\dev\ice-essay-drill`) 구축 및 태블릿 펜 필기 지원 완료.
- `c:\대학시험\NotebookLM_소스\06_실전_모의시험지_6대문항_장문서술_모범답안.md`와 앱 데이터(`ice-final-exam.json`) 100% 동기화 유지.

## 2. 핵심 결정 사항
- 무의존성 ES Modules 정적 웹앱(포트 `4183`, SSE 핫리로드, `앱실행.bat` 원클릭 실행).
- 세부문항 답안 기본 모드를 `✏️ 펜 필기` 캔버스로 전환(`⌨️ 타이핑` 전환 지원).
- Pointer Events + 고해상도(DPR) 베지어 곡선 + 필압 + `🖋️ 펜 전용`(손바닥/손가락 터치 무시, 세로 스크롤 허용) + 벡터 스트로크 `localStorage` 자동 저장(`drawings`, `inputModes`, `penOnly`).
- `localStorage` 구버전 호환(`tests/check-legacy.mjs`) 유지.

## 3. 변경된 파일
- `public/js/handwriting.js` (신규), `public/js/{app,storage}.js`, `public/styles.css`
- `scripts/check.mjs`, `tests/check-legacy.mjs`, `HANDOFF.md`

## 4. 막힌 문제 / 주의사항
- 개인용 로컬 전용 앱(원격 Git 미연결). `10_p202_저압EGR_배관구성도.png` 원본 슬라이드 하단 오타 주의 배지 자동 표시됨.

## 5. 다음 할 일
1. `앱실행.bat` 더블클릭으로 브라우저 열기 후 태블릿 펜으로 장문 서술 인출 및 루브릭 자가 채점 진행.
