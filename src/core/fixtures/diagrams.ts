// plain-diagram's two example fills (an architecture and a table tree), shared by its layout and lint tests.
export const ARCH = {
  title: "구조", explain: "웹, 백엔드, 에이전트가 이렇게 이어진다.",
  nodes: "React 웹|Vite\tExpress 백엔드|요금 계산, 추천\tMySQL\n\tGo 에이전트|내 서버에 설치\n\tClaude Code|claude -p로 진단하고 조치",
  edges: "React 웹\t<->\tExpress 백엔드\tREST·WebSocket\nExpress 백엔드\t--\tMySQL\nGo 에이전트\t->\tExpress 백엔드\t지표 전송\nGo 에이전트\t->\tClaude Code\t요청이 오면 실행",
};
export const TREE = {
  title: "테이블", explain: "회원 한 명이 서버 여러 대를 가진다.",
  nodes: "\t\tmetrics|지표\n\t\talerts|알림\nusers|회원\tservers|서버\tbilling|요금\n\t\tconsultations|상담\ttool_calls|실행 명령\n\t\tsessions|접속",
  edges: ["users\t--\tservers\t1:N", ...["metrics", "alerts", "billing", "consultations", "sessions"].map((t) => `servers\t--\t${t}\t1:N`), "consultations\t--\ttool_calls\t1:N"].join("\n"),
};
