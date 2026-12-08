# HANDOFF — ice-essay-drill

## 1. 목표 및 현재 상태
- 내연기관 기말고사(상단 그래프·선도 제시 + 손풀기 유도 + 10분+ 장문 서술) 대비 로컬 웹앱(`C:\dev\ice-essay-drill`) 구축 및 검증 완료.
- `c:\대학시험\NotebookLM_소스\06_실전_모의시험지_6대문항_장문서술_모범답안.md`(+ `.txt`)와 앱 데이터(`ice-final-exam.json`) 100% 동기화 완료.

## 2. 핵심 결정 사항
- 무의존성 ES Modules 정적 웹앱(포트 `4183`, SSE 핫리로드, `앱실행.bat` 원클릭 실행).
- 4대 탭: 실전 시험지 쓰기(6대문항·20세부문항·10분 페이싱 타이머·3단계 힌트·루브릭 자가채점), 수식 유도 스텝(8개), 18대 그래프 플래시, 약점·놓친 루브릭 복습.
- `localStorage` 상태 마이그레이션/폴백(`tests/check-legacy.mjs`) 및 KaTeX 수식 렌더링(+ 오프라인 폴백) 적용.

## 3. 변경된 파일
- `package.json`, `.gitignore`, `앱실행.bat`, `HANDOFF.md`
- `scripts/serve.mjs`, `scripts/check.mjs`, `tests/check-legacy.mjs`
- `public/index.html`, `public/styles.css`, `public/js/{app,math,storage}.js`
- `public/data/ice-final-exam.json`, `public/images/*.png` (18장)

## 4. 막힌 문제 / 주의사항
- 개인용 로컬 전용 앱(원격 Git 미연결). `10_p202_저압EGR_배관구성도.png` 원본 슬라이드 하단 오타 주의 배지 자동 표시됨.

## 5. 다음 할 일
1. `앱실행.bat` 더블클릭으로 브라우저 열기 후 6대문항 장문 인출 및 루브릭 자가 채점 진행.
