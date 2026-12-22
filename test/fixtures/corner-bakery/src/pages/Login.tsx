import { useState } from "react";
import { lovable } from "@/integrations/lovable/index";

export default function Login() {
  const [error, setError] = useState("");
  const google = async () => {
    const result = await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin });
    if (result.error) setError(result.error.message);
  };
  return (
    <main>
      <button onClick={google}>Continue with Google</button>
      <p>{error}</p>
    </main>
  );
}
