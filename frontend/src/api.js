export const API_BASE = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");

export async function getInvoices() {
  const response = await fetch(`${API_BASE}/api/v1/invoices`);
  if (!response.ok) {
    throw new Error(`Failed to fetch invoices: ${response.statusText}`);
  }
  return await response.json();
}

export async function createManualInvoice(payload) {
  const response = await fetch(`${API_BASE}/api/v1/invoices/manual`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(`Failed to commit invoice: ${response.statusText}`);
  }
  return await response.json();
}

export async function updateInvoiceStatus(invoiceId, status, comments = "") {
  const response = await fetch(`${API_BASE}/api/v1/invoices/${invoiceId}/adjudicate`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, comments })
  });
  if (!response.ok) {
    throw new Error(`Failed to update status: ${response.statusText}`);
  }
  return await response.json();
}

export async function deleteInvoice(invoiceId) {
  const response = await fetch(`${API_BASE}/api/v1/invoices/${invoiceId}`, {
    method: "DELETE"
  });
  if (!response.ok) {
    throw new Error(`Failed to delete invoice: ${response.statusText}`);
  }
  return await response.json();
}

export async function uploadChatInvoiceFile(file) {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${API_BASE}/api/v1/invoices/upload`, {
    method: "POST",
    body: formData
  });
  if (!response.ok) {
    throw new Error(`Failed to upload invoice: ${response.statusText}`);
  }
  return await response.json();
}

export async function queryAiAssistant(prompt) {
  const response = await fetch(`${API_BASE}/api/v1/chat/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt })
  });
  if (!response.ok) {
    throw new Error(`Assistant query failed: ${response.statusText}`);
  }
  return await response.json();
}

// ------------------------------------------------------------------------------
// ADMIN & USER TELEMETRY API
// ------------------------------------------------------------------------------
export async function startUserSession(user_email, user_name) {
  try {
    const res = await fetch(`${API_BASE}/api/v1/telemetry/session/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_email, user_name })
    });
    return await res.json();
  } catch (err) {
    console.warn("Telemetry session start fallback:", err.message);
    return { session_id: "LOCAL-" + Date.now() };
  }
}

export async function endUserSession(session_id) {
  if (!session_id || session_id.startsWith("LOCAL-")) return;
  try {
    await fetch(`${API_BASE}/api/v1/telemetry/session/end`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id })
    });
  } catch (err) {
    console.warn("Telemetry session end fallback:", err.message);
  }
}

export async function sendTelemetryLog(user_email, user_name, action, details, target_id = null) {
  try {
    await fetch(`${API_BASE}/api/v1/telemetry/log`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_email, user_name, action, details, target_id })
    });
  } catch (err) {
    console.warn("Telemetry remote log fallback:", err.message);
  }
}

export async function getAdminTelemetry() {
  const res = await fetch(`${API_BASE}/api/v1/admin/telemetry`);
  if (!res.ok) {
    throw new Error(`Failed to fetch admin telemetry: ${res.statusText}`);
  }
  return await res.json();
}