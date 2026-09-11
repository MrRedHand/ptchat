type AgentState =
  | { type: "idle" }
  | { type: "thinking" }
  | { type: "calling_tool"; tool: string }
  | { type: "awaiting_user_input"; question: string }
  | { type: "awaiting_approval"; action: Action }
  | { type: "streaming"; content: string }
  | { type: "completed"; result: Result }
  | { type: "error"; error: Error };