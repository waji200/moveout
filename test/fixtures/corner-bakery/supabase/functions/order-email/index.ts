Deno.serve(async () => {
  const key = Deno.env.get("RESEND_API_KEY");
  return new Response(key ? "ok" : "missing");
});
