import { createFileRoute } from "@tanstack/react-router";

const GEMINI_IMAGE_MODEL = "gemini-2.5-flash-image";
const GEMINI_IMAGE_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_IMAGE_MODEL}:generateContent`;

type GeminiImageResponse = {
  candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[];
};

/** Generates one studio image through Google Gemini using the server-side GEMINI_API_KEY. */
export const Route = createFileRoute("/api/image")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const prompt = (url.searchParams.get("prompt") ?? "").trim().slice(0, 1500);
        if (!prompt) return new Response("Describe your scene first.", { status: 400 });
        const key = process.env["GEMINI_API_KEY"]?.trim();
        if (!key) return new Response("Image generation needs GEMINI_API_KEY.", { status: 503 });
        let res: Response;
        try {
          res = await fetch(GEMINI_IMAGE_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: { responseModalities: ["IMAGE"] },
            }),
          });
        } catch {
          return new Response("The image service could not be reached.", { status: 503 });
        }
        if (!res.ok) {
          await res.text().catch(() => "");
          return new Response("The image service is busy or unavailable.", { status: res.status === 429 ? 429 : 503 });
        }
        const data = (await res.json().catch(() => null)) as GeminiImageResponse | null;
        const image = data?.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
        if (!image?.data) return new Response("The image service did not return an image.", { status: 502 });
        return new Response(new Uint8Array(Buffer.from(image.data, "base64")), {
          status: 200,
          headers: {
            "Content-Type": image.mimeType || "image/png",
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
