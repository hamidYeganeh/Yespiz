type Intent = {
  clientSecret: string;
  method: string;
  customerSessionClientSecret?: string;
};

// A reload can reach the original checkout URL after the webhook has already
// completed the payment. Read its status before offering another attempt.
export async function openIntent(
  path: string,
  api: typeof import("../../auth/actions").api,
): Promise<Intent | null> {
  try {
    return await api<Intent>(path + "/stripe-intent", {}, "POST");
  } catch (error) {
    const result = await api<{ status: string }>(path + "/payments");
    if (result.status === "paid") return null;
    throw error;
  }
}
