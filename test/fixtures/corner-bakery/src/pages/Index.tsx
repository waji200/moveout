import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";

const hero = "/__l5e/assets-v1/3f0c6f0a-51f7-4a52-9d3c-0f6f6f9f1a11/storefront.jpg";

export default function Index() {
  const [answer, setAnswer] = useState("");
  const ask = async () => {
    const { data } = await supabase.functions.invoke("ask-baker", { body: { question: "What is fresh?" } });
    setAnswer(data?.answer ?? "");
  };
  return (
    <main>
      <img src={hero} alt="The bakery from the street" />
      <img src="/__l5e/assets-v1/9b7a1c2d-0e4f-4c1b-8d55-7a9e2f3b4c5d/sourdough%20loaf.jpg" alt="Sourdough" />
      <button onClick={ask}>Ask the baker</button>
      <p>{answer}</p>
    </main>
  );
}
