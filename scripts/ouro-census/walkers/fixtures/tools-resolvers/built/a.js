exports.tools = [
  { tool: { type: "function", function: { name: "restart_box", description: "Restart the box." } }, approvalPolicy: () => ({ kind: "required" }) },
  { tool: { type: "function", function: { name: "list_box", description: "List the box." } } },
];
