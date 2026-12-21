// Keep ids short and stable: saved progress points to these ids.
export const roadmaps = [
  {
    id: "python",
    stages: [
      {
        name: "Stage 1: Getting started",
        topics: [
          { id: "py-install", label: "Install Python and a code editor" },
          { id: "py-hello", label: "Print, variables and types" },
          { id: "py-input", label: "Get input and show output" },
        ],
      },
      {
        name: "Stage 2: The basics",
        topics: [
          { id: "py-if", label: "Conditions: if / else" },
          { id: "py-loop", label: "Loops: for and while" },
          { id: "py-list", label: "Lists and basic list methods" },
          { id: "py-dict", label: "Dictionaries (key/value data)" },
        ],
      },
      {
        name: "Stage 3: Functions and files",
        topics: [
          { id: "py-func", label: "Write and call functions" },
          { id: "py-import", label: "Modules and imports" },
          { id: "py-file", label: "Read and write files" },
          { id: "py-error", label: "Handle errors with try / except" },
        ],
      },
      {
        name: "Stage 4: Next steps",
        topics: [
          { id: "py-pip", label: "Install packages with pip" },
          { id: "py-project", label: "Build one small project" },
        ],
      },
    ],
  },
  {
    id: "network",
    stages: [
      {
        name: "Stage 1: How networks work",
        topics: [
          { id: "net-ip", label: "What an IP address is" },
          { id: "net-dns", label: "What DNS does" },
          { id: "net-ports", label: "Ports and common protocols" },
          { id: "net-http", label: "How HTTP requests work" },
        ],
      },
      {
        name: "Stage 2: Security basics",
        topics: [
          { id: "net-https", label: "How HTTPS protects traffic" },
          { id: "net-passwords", label: "Good password habits" },
          { id: "net-2fa", label: "Two-factor authentication" },
          { id: "net-updates", label: "Updates and backups" },
        ],
      },
      {
        name: "Stage 3: Safe habits",
        topics: [
          { id: "net-phishing", label: "Spot phishing and scams" },
          { id: "net-wifi", label: "Public Wi-Fi and VPN basics" },
          { id: "net-perms", label: "App permissions and least access" },
        ],
      },
    ],
  },
  {
    id: "automation",
    stages: [
      {
        name: "Stage 1: Python + network basics",
        topics: [
          { id: "auto-ip", label: "Work with IP addresses in Python (ipaddress)" },
          { id: "auto-requests", label: "Make HTTP requests and read JSON" },
          { id: "auto-socket", label: "Basic socket connection" },
        ],
      },
      {
        name: "Stage 2: Small automation tools",
        topics: [
          { id: "auto-scan", label: "Check ports/connectivity in a lab" },
          { id: "auto-ssh", label: "Run a remote command over SSH (lab only)" },
          { id: "auto-monitor", label: "Simple network check script" },
        ],
      },
    ],
  },
];
