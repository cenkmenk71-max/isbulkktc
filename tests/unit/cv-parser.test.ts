import assert from "node:assert/strict";
import test from "node:test";
import { canImportResume } from "../../src/features/candidates/resume-import-authorization";
import {
  cvParserSystemPrompt,
  normalizeRawAiCvPayload,
  parseResumeWithFallback,
} from "../../src/server/ai/cv-parser-core";
import { cvParserOutputSchema } from "../../src/server/ai/cv-zod-schema";

const output = {
  phone: null,
  headline: "Инженер-программист",
  location: "Mağusa",
  skills: ["TypeScript"],
  experience: [],
  education: [],
  languages: [],
  certifications: [],
  summary: null,
  links: [],
};

function makeFile(name = "resume.txt"): File {
  return new File(["Synthetic CV text"], name, { type: "text/plain" });
}

function geminiResponse(value: unknown): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
    }),
    { status: 200 },
  );
}

function groqResponse(value: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(value) } }],
    }),
    { status: 200 },
  );
}

test("CV parsing instructions cover Turkish, English, Russian, and column layouts", () => {
  assert.match(cvParserSystemPrompt, /Turkish, English, Russian/);
  assert.match(cvParserSystemPrompt, /two-column or table layouts/);
  assert.match(cvParserSystemPrompt, /Never infer or invent information/);
});

test("keeps valid skills when one provider skill exceeds the field limit", () => {
  const parsed = cvParserOutputSchema.parse({
    phone: null,
    headline: null,
    location: null,
    skills: ["JavaScript", "x".repeat(90), "React", "Python"],
    experience: [],
    education: [],
    languages: [],
    certifications: [],
    summary: null,
    links: [],
  });

  assert.deepEqual(parsed.skills, ["JavaScript", "React", "Python"]);
});

test("normalizes skill aliases and nested skill groups into a flat deduplicated list", () => {
  const normalized = normalizeRawAiCvPayload({
    skills: [],
    keySkills: [
      { category: "Technical", items: ["TypeScript", "React"] },
      { category: "Data", skills: ["PostgreSQL", "Docker"] },
    ],
    technicalCompetencies: ["PostgreSQL", "AWS"],
    softSkills: [{ name: "Teamwork" }, { label: "Communication" }],
    technologies: "Kubernetes, Terraform",
  }) as { skills?: string[] };

  assert.deepEqual(normalized.skills, [
    "TypeScript",
    "React",
    "PostgreSQL",
    "Docker",
    "AWS",
    "Teamwork",
    "Communication",
    "Kubernetes",
    "Terraform",
  ]);
});

test("normalizes more than 40 distinct skills to the storage-safe first 40", () => {
  const sourceSkills = Array.from({ length: 45 }, (_, index) => `Skill ${index + 1}`);
  const normalized = normalizeRawAiCvPayload({
    skills: sourceSkills,
  }) as { skills?: string[] };

  assert.deepEqual(normalized.skills, sourceSkills.slice(0, 40));
  assert.equal(cvParserOutputSchema.parse({
    ...output,
    skills: normalized.skills,
  }).skills.length, 40);
});

test("normalizes object-shaped skills collections without leaking category labels", () => {
  const normalized = normalizeRawAiCvPayload({
    skills: {
      technical: ["Python", "FastAPI"],
      soft: ["Problem solving"],
    },
  }) as { skills?: string[] };

  assert.deepEqual(normalized.skills, ["Python", "FastAPI", "Problem solving"]);
});

test("AI phone aliases normalize and survive canonical provider parsing", async () => {
  const normalized = normalizeRawAiCvPayload({
    phoneNumber: "+90 533 123 45 67",
  }) as { phone?: string };
  assert.equal(normalized.phone, "+90 533 123 45 67");
  const nested = normalizeRawAiCvPayload({
    phone: "",
    contactInfo: { mobileNumber: "+357 99 123456" },
  }) as { phone?: string };
  assert.equal(nested.phone, "+357 99 123456");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => geminiResponse({
    ...output,
    phone: "+90 533 123 45 67",
  });

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile(),
      "Alex Example\nProfessional Title: Product Designer",
      { geminiApiKey: "test-gemini-key" },
    );
    assert.equal(draft?.phone, "+90 533 123 45 67");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runs a focused vision skills recovery when the broad CV pass misses skills", async () => {
  const originalFetch = globalThis.fetch;
  const visionPrompts: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("generativelanguage.googleapis.com")) {
      return geminiResponse({ ...output, skills: [] });
    }

    const request = JSON.parse(String(init?.body)) as {
      messages: Array<{ role: string; content: Array<{ type: string; text?: string }> }>;
    };
    const userText = request.messages.find((message) => message.role === "user")
      ?.content.find((part) => part.type === "text")?.text ?? "";
    visionPrompts.push(userText);

    return groqResponse({
      ...output,
      skills: visionPrompts.length === 1 ? [] : ["TypeScript", "React", "PostgreSQL"],
    });
  };

  try {
    const { draft, diagnostics } = await parseResumeWithFallback(
      makeFile("skills-recovery.pdf"),
      "",
      {
        geminiApiKey: "test-gemini-key",
        groqApiKey: "test-groq-key",
        groqVisionModel: "test-vision-model",
      },
      ["data:image/jpeg;base64,AAAA"],
    );

    assert.deepEqual(draft?.skills, ["TypeScript", "React", "PostgreSQL"]);
    assert.equal(visionPrompts.length, 2);
    assert.match(visionPrompts[1] ?? "", /FOCUSED SKILLS RECOVERY PASS/);
    assert.ok(diagnostics.warnings.some((warning) => warning.includes("Skills recovered")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Groq runs when Gemini is not configured and returns the canonical district", async () => {
  const originalFetch = globalThis.fetch;
  const requests: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), init });
    return groqResponse(output);
  };

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile(),
      "Профессиональная специализация: Инженер-программист",
      { groqApiKey: "test-groq-key" },
    );

    assert.equal(requests.length, 1);
    assert.match(requests[0]?.url ?? "", /api\.groq\.com/);
    const payload = JSON.parse(String(requests[0]?.init?.body)) as {
      response_format: { json_schema: { strict: boolean } };
    };
    assert.equal(payload.response_format.json_schema.strict, true);
    assert.equal(draft?.headline, "Инженер-программист");
    assert.equal(draft?.location, "Mağusa");
    assert.equal(draft?.summary, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini 429 falls back to Groq after retry with fallback model", async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    requests.push(url);
    return url.includes("generativelanguage.googleapis.com")
      ? new Response("{}", { status: 429 })
      : groqResponse(output);
  };

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile(),
      "Профессиональная специализация: Инженер-программист",
      {
        geminiApiKey: "test-gemini-key",
        groqApiKey: "test-groq-key",
      },
    );

    assert.equal(requests.length, 4);
    assert.match(requests[0] ?? "", /generativelanguage\.googleapis\.com/);
    assert.match(requests[1] ?? "", /generativelanguage\.googleapis\.com/);
    assert.match(requests[2] ?? "", /generativelanguage\.googleapis\.com/);
    assert.match(requests[3] ?? "", /api\.groq\.com/);
    assert.equal(draft?.headline, "Инженер-программист");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini 3.5 Flash Lite is tried first, then fallbacks", async () => {
  const originalFetch = globalThis.fetch;
  const models: string[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    const model = url.pathname.match(/models\/([^:]+)/)?.[1] ?? "";
    models.push(model);
    return model === "gemini-3.8-flash"
      ? new Response("{}", { status: 503 })
      : geminiResponse(output);
  };

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile(),
      "Профессиональная специализация: Инженер-программист",
      {
        geminiApiKey: "test-gemini-key",
        geminiModel: "gemini-3.8-flash",
      },
    );

    assert.deepEqual(models, ["gemini-3.5-flash-lite"]);
    assert.equal(draft?.headline, "Инженер-программист");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a missing Gemini model falls back to 3.5 Flash Lite first", async () => {
  const originalFetch = globalThis.fetch;
  const models: string[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    const model = url.pathname.match(/models\/([^:]+)/)?.[1] ?? "";
    models.push(model);
    return model === "missing-model"
      ? new Response("{}", { status: 404 })
      : geminiResponse(output);
  };

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile(),
      "Professional title: Product manager",
      {
        geminiApiKey: "test-gemini-key",
        geminiModel: "missing-model",
        geminiFallbackModel: "gemini-3.6-flash",
      },
    );

    assert.deepEqual(models, ["gemini-3.5-flash-lite"]);
    assert.equal(draft?.headline, "Инженер-программист");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("scanned PDFs use Groq Vision with a valid model", async () => {
  const originalFetch = globalThis.fetch;
  const models: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("generativelanguage.googleapis.com")) {
      return new Response("{}", { status: 503 });
    }

    const payload = JSON.parse(String(init?.body)) as {
      model: string;
      max_completion_tokens: number;
      messages: { content: unknown[] }[];
      response_format: { type: string };
    };
    models.push(payload.model);
    assert.equal(payload.response_format.type, "json_object");
    const userContent = payload.messages[1]?.content;
    const imageItem = userContent?.[1] as { image_url?: { url: string } } | undefined;
    if (payload.model !== "qwen/qwen3.8-27b") {
      return new Response("{}", { status: 404 });
    }

    assert.equal(payload.max_completion_tokens, 4_000);
    assert.equal(imageItem?.image_url?.url, "data:image/jpeg;base64,dGVzdA==");
    return groqResponse(output);
  };

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile("resume.pdf"),
      "",
      {
        geminiApiKey: "test-gemini-key",
        geminiModel: "gemini-3.8-flash",
        geminiFallbackModel: "gemini-3.8-flash",
        groqApiKey: "test-groq-key",
        groqVisionModel: "qwen/qwen3.8-27b",
      },
      ["data:image/jpeg;base64,dGVzdA=="],
    );

    assert.deepEqual(models, ["qwen/qwen3.8-27b"]);
    assert.equal(draft?.headline, "Инженер-программист");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Groq Vision retries a 429 after the provider Retry-After interval", async () => {
  const originalFetch = globalThis.fetch;
  let visionRequests = 0;

  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /api\.groq\.com/);
    const payload = JSON.parse(String(init?.body)) as {
      model: string;
      messages: { content: unknown[] }[];
    };
    assert.equal(payload.model, "qwen/qwen3.8-27b");
    assert.ok(payload.messages[1]?.content?.length);

    visionRequests += 1;
    if (visionRequests === 1) {
      return new Response(
        JSON.stringify({
          error: {
            message: "Rate limit reached. Please try again in 0s.",
            type: "tokens",
            code: "rate_limit_exceeded",
          },
        }),
        {
          status: 429,
          headers: { "retry-after": "0" },
        },
      );
    }
    return groqResponse(output);
  };

  try {
    const { draft, diagnostics } = await parseResumeWithFallback(
      makeFile("resume.pdf"),
      "",
      {
        groqApiKey: "test-groq-key",
        groqVisionModel: "qwen/qwen3.8-27b",
      },
      ["data:image/jpeg;base64,dGVzdA=="],
    );

    assert.equal(visionRequests, 2);
    assert.equal(draft?.headline, "Инженер-программист");
    assert.deepEqual(diagnostics.providersUsed, ["groq-vision"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini partial output falls through to Groq text when CV evidence is missing", async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push(url);

    if (url.includes("generativelanguage.googleapis.com")) {
      return geminiResponse({
        ...output,
        headline: "Product Designer",
        location: null,
        certifications: [],
      });
    }

    return groqResponse({
      ...output,
      headline: "Product Designer",
      certifications: [
        {
          name: "Google UX Design Certificate",
          issuer: "Google",
          issueDate: "2022",
          expiryDate: "",
        },
      ],
    });
  };

  try {
    const { draft, diagnostics } = await parseResumeWithFallback(
      makeFile("resume.pdf"),
      "PROFESSIONAL TITLE: Product Designer\nCERTIFICATIONS\nGoogle UX Design Certificate - Google - 2022",
      {
        geminiApiKey: "test-gemini-key",
        geminiModel: "gemini-3.8-flash",
        groqApiKey: "test-groq-key",
      },
    );

    assert.equal(requests.length, 2);
    assert.match(requests[0] ?? "", /generativelanguage\.googleapis\.com/);
    assert.match(requests[1] ?? "", /api\.groq\.com/);
    assert.equal(draft?.headline, "Product Designer");
    assert.equal(draft?.certifications?.length, 1);
    assert.equal(draft?.certifications?.[0]?.name, "Google UX Design Certificate");
    assert.equal(draft?.certifications?.[0]?.issuer, "Google");
    assert.deepEqual(diagnostics.providersUsed, ["gemini", "groq"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini is tried first and Groq Vision enriches an image-only PDF result", async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push(url);

    if (url.includes("generativelanguage.googleapis.com")) {
      return geminiResponse({
        ...output,
        headline: "Yazılım Geliştirici",
        location: "Lefkoşa",
      });
    }

    const payload = JSON.parse(String(init?.body)) as {
      model: string;
      response_format: { type: string };
      messages: { content: unknown[] }[];
    };
    assert.equal(payload.model, "qwen/qwen3.8-27b");
    assert.equal(payload.response_format.type, "json_object");

    const userContent = payload.messages[1]?.content;
    const imageItem = userContent?.[1] as { image_url?: { url: string } } | undefined;
    assert.equal(imageItem?.image_url?.url, "data:image/jpeg;base64,dGVzdA==");

    return groqResponse({
      headline: "Yazılım Geliştirici",
      location: "Lefkoşa",
      skills: ["TypeScript", "React", "AWS"],
      experience: [
        {
          role: "Geliştirici",
          organization: "Acme",
          location: "Lefkoşa",
          startDate: "2020",
          endDate: "2023",
          description: "Web geliştirme",
        },
      ],
      education: [
        {
          institution: "Üniversite",
          qualification: "Lisans",
          field: "Bilgisayar Mühendisliği",
          startDate: "2016",
          endDate: "2020",
          description: "",
        },
      ],
      languages: [{ name: "Türkçe", proficiency: "Native" }],
      certifications: [{ name: "AWS Certified", issuer: "Amazon", issueDate: "2021", expiryDate: "" }],
      summary: "Yazılım geliştirici özet.",
      links: [{ label: "GitHub", url: "https://github.com/me" }],
    });
  };

  try {
    const { draft, diagnostics } = await parseResumeWithFallback(
      makeFile("resume.pdf"),
      "",
      {
        geminiApiKey: "test-gemini-key",
        geminiModel: "gemini-3.8-flash",
        groqApiKey: "test-groq-key",
        groqVisionModel: "qwen/qwen3.8-27b",
      },
      ["data:image/jpeg;base64,dGVzdA=="],
    );

    assert.equal(requests.length, 2);
    assert.match(requests[0] ?? "", /generativelanguage\.googleapis\.com/);
    assert.match(requests[1] ?? "", /api\.groq\.com/);
    assert.equal(diagnostics.providerUsed, "groq-vision");
    assert.deepEqual(diagnostics.providersUsed, ["gemini", "groq-vision"]);
    assert.equal(draft?.headline, "Yazılım Geliştirici");
    assert.equal(draft?.location, "Lefkoşa");
    assert.deepEqual(draft?.skills, ["TypeScript", "React", "AWS"]);
    assert.equal(draft?.experience?.length, 1);
    assert.equal(draft?.experience?.[0]?.role, "Geliştirici");
    assert.equal(draft?.experience?.[0]?.organization, "Acme");
    assert.equal(draft?.experience?.[0]?.startDate, "2020");
    assert.equal(draft?.experience?.[0]?.endDate, "2023");
    assert.equal(draft?.education?.length, 1);
    assert.equal(draft?.education?.[0]?.institution, "Üniversite");
    assert.equal(draft?.education?.[0]?.qualification, "Lisans");
    assert.equal(draft?.education?.[0]?.field, "Bilgisayar Mühendisliği");
    assert.equal(draft?.languages?.length, 1);
    assert.equal(draft?.languages?.[0]?.name, "Türkçe");
    assert.equal(draft?.languages?.[0]?.proficiency, "Native");
    assert.equal(draft?.certifications?.length, 1);
    assert.equal(draft?.certifications?.[0]?.name, "AWS Certified");
    assert.equal(draft?.certifications?.[0]?.issuer, "Amazon");
    assert.equal(draft?.summary, "Yazılım geliştirici özet.");
    assert.deepEqual(draft?.links, [{ label: "GitHub", url: "https://github.com/me" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini preserves Russian CV content and sends the multilingual instructions", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody = "";
  globalThis.fetch = async (_input, init) => {
    requestBody = String(init?.body);
    return geminiResponse(output);
  };

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile(),
      "РЕЗЮМЕ\nПрофессиональная специализация: Инженер-программист",
      { geminiApiKey: "test-gemini-key" },
    );
    const payload = JSON.parse(requestBody) as {
      systemInstruction: { parts: { text: string }[] };
      generationConfig: {
        responseMimeType: string;
      };
    };

    assert.equal(draft?.headline, "Инженер-программист");
    assert.match(payload.systemInstruction.parts[0]?.text ?? "", /Turkish, English, Russian/);
    // Schema is now embedded in the system prompt, not in generationConfig.responseSchema
    assert.match(payload.systemInstruction.parts[0]?.text ?? "", /Return ONLY a JSON object matching this exact schema/);
    assert.match(payload.systemInstruction.parts[0]?.text ?? "", /"headline": string \| null/);
    assert.match(payload.systemInstruction.parts[0]?.text ?? "", /"location": "Lefkoşa"/);
    assert.equal(payload.generationConfig.responseMimeType, "application/json");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("both providers failing falls back to the local multilingual parser", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) =>
    new Response("{}", {
      status: String(input).includes("generativelanguage.googleapis.com")
        ? 503
        : 429,
    });

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile(),
      "PROFESSIONAL TITLE: Senior analyst\nSKILLS: SQL, Python",
      {
        geminiApiKey: "test-gemini-key",
        groqApiKey: "test-groq-key",
      },
    );

    assert.equal(draft?.headline, "Senior analyst");
    assert.deepEqual(draft?.skills, ["SQL", "Python"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the local parser handles Turkish, English, and Russian CV headings", async () => {
  const examples = [
    ["UZMANLIK ALANI: Yazılım geliştirici", "Yazılım geliştirici"],
    ["PROFESSIONAL TITLE: Product manager", "Product manager"],
    ["Профессиональная специализация: Инженер", "Инженер"],
  ] as const;

  for (const [text, expectedHeadline] of examples) {
    const { draft } = await parseResumeWithFallback(makeFile(), text, {});
    assert.equal(draft?.headline, expectedHeadline);
  }
});

test("the active candidate is authorized and anonymous or inactive accounts are rejected", () => {
  assert.equal(canImportResume(null), false);
  assert.equal(canImportResume({ status: "suspended" }), false);
  assert.equal(canImportResume({ status: "active" }), true);
});

test("partial text draft + pageImages triggers Groq Vision merge filling all arrays", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("generativelanguage.googleapis.com")) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      headline: "Yazılım Geliştirici",
                      location: "Lefkoşa",
                      skills: ["TypeScript"],
                      experience: [],
                      education: [],
                      languages: [],
                      certifications: [],
                      summary: null,
                      links: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }
    return groqResponse({
      headline: "Yazılım Geliştirici",
      location: "Lefkoşa",
      skills: ["TypeScript", "React"],
      experience: [
        {
          role: "Geliştirici",
          organization: "Acme",
          location: "Lefkoşa",
          startDate: "2020",
          endDate: "2023",
          description: "Web",
        },
      ],
      education: [
        {
          institution: "Üniversite",
          qualification: "Lisans",
          field: "Bilgisayar",
          startDate: "2016",
          endDate: "2020",
          description: "",
        },
      ],
      languages: [{ name: "Türkçe", proficiency: "Native" }],
      certifications: [{ name: "AWS", issuer: "Amazon", issueDate: "2021", expiryDate: "" }],
      summary: null,
      links: [],
    });
  };

  try {
    const { draft } = await parseResumeWithFallback(
      makeFile("resume.pdf"),
      "",
      {
        geminiApiKey: "test-gemini-key",
        geminiModel: "gemini-3.8-flash",
        groqApiKey: "test-groq-key",
        groqVisionModel: "qwen/qwen3.8-27b",
      },
      ["data:image/jpeg;base64,dGVzdA=="],
    );

    assert.equal(draft?.headline, "Yazılım Geliştirici");
    assert.equal(draft?.experience?.length, 1);
    assert.equal(draft?.experience?.[0]?.role, "Geliştirici");
    assert.equal(draft?.education?.length, 1);
    assert.equal(draft?.languages?.length, 1);
    assert.equal(draft?.certifications?.length, 1);
    assert.equal(draft?.certifications?.[0]?.name, "AWS");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("normalizeRawAiCvPayload converts alternate AI keys to canonical schema", () => {
  const normalized = normalizeRawAiCvPayload({
    headline: "Yazılım Geliştirici",
    location: "Lefkoşa",
    skills: ["TypeScript"],
    experience: [
      {
        position: "Geliştirici",
        employer: "Acme",
        period: "2020 - 2023",
        summary: "Web geliştirme\nEkip yönetimi",
      },
    ],
    education: [
      {
        degree: "Lisans",
        university: "Üniversite",
        graduationYear: "2020",
      },
    ],
    languages: ["Türkçe (Ana Dil)", "İngilizce (İleri)", "Fransızca / B2"],
    certifications: ["AWS Sertifikası"],
    summary: null,
    links: [],
  }) as {
    experience: Array<{ role?: string; organization?: string; startDate?: string; endDate?: string }>;
    education: Array<{ institution?: string; qualification?: string; startDate?: string; endDate?: string }>;
    languages: Array<{ name?: string; proficiency?: string }>;
    certifications: Array<{ name?: string; issuer?: string; issueDate?: string; expiryDate?: string }>;
  };

  assert.deepEqual(normalized.experience, [
    {
      role: "Geliştirici",
      organization: "Acme",
      location: "",
      startDate: "2020",
      endDate: "2023",
      description: "Web geliştirme\nEkip yönetimi",
    },
  ]);
  assert.deepEqual(normalized.education, [
    {
      institution: "Üniversite",
      qualification: "Lisans",
      field: "",
      startDate: "2020",
      endDate: "",
      description: "",
    },
  ]);
  assert.equal(normalized.languages.length, 3);
  assert.equal(normalized.languages[0]?.name, "Türkçe");
  assert.equal(normalized.languages[0]?.proficiency, "Native");
  assert.equal(normalized.languages[1]?.name, "İngilizce");
  assert.equal(normalized.languages[1]?.proficiency, "C1");
  assert.equal(normalized.languages[2]?.name, "Fransızca");
  assert.equal(normalized.languages[2]?.proficiency, "B2");
  assert.deepEqual(normalized.certifications, [
    { name: "AWS Sertifikası", issuer: "", issueDate: "", expiryDate: "" },
  ]);
});

test("provider field aliases normalize skills, summary, education majors, and URL links", () => {
  const normalized = normalizeRawAiCvPayload({
    title: "Product Designer",
    currentLocation: "Girne",
    professionalSummary: "Product designer with research experience.",
    skills: "Figma, UX Research; Prototyping",
    education: [
      {
        school: "Eastern Mediterranean University",
        degree: "Bachelor",
        major: "Visual Communication Design",
        graduationYear: "2020",
      },
    ],
    links: [
      "github.com/example",
      { platform: "LinkedIn", href: "linkedin.com/in/example" },
    ],
  }) as {
    headline: string;
    location: string;
    summary: string;
    skills: string[];
    education: Array<{ institution: string; qualification: string; field: string; startDate: string }>;
    links: Array<{ label: string; url: string }>;
  };

  assert.equal(normalized.headline, "Product Designer");
  assert.equal(normalized.location, "Girne");
  assert.equal(normalized.summary, "Product designer with research experience.");
  assert.deepEqual(normalized.skills, ["Figma", "UX Research", "Prototyping"]);
  assert.equal(normalized.education[0]?.institution, "Eastern Mediterranean University");
  assert.equal(normalized.education[0]?.qualification, "Bachelor");
  assert.equal(normalized.education[0]?.field, "Visual Communication Design");
  assert.equal(normalized.education[0]?.startDate, "2020");
  assert.deepEqual(normalized.links, [
    { label: "", url: "github.com/example" },
    { label: "LinkedIn", url: "linkedin.com/in/example" },
  ]);
});

test("normalizeRawAiCvPayload accepts alternate top-level section keys", () => {
  const normalized = normalizeRawAiCvPayload({
    professional_title: "Senior Architect",
    current_location: "Girne",
    professional_summary: "Architect with ten years of experience.",
    skills: [],
    technicalSkills: ["Revit", "AutoCAD"],
    experience: [],
    workExperience: [
      {
        jobTitle: "Senior Architect",
        companyName: "Example Studio",
        start_date: "2018",
        end_date: "2024",
        responsibilities: ["Project leadership", "Design reviews"],
      },
    ],
    education: [],
    educationHistory: [
      {
        college: "Cyprus University",
        degree: "Bachelor",
        field_of_study: "Architecture",
        period: "2013 - 2017",
      },
    ],
    languageSkills: [{ language: "English", fluency: "C1" }],
    certificates: [{ certification: "LEED AP", issuingOrganization: "USGBC", year: "2021" }],
    profileLinks: [{ platform: "Portfolio", website: "https://example.com" }],
  }) as {
    headline: string;
    location: string;
    summary: string;
    skills: string[];
    experience: Array<{ role: string; organization: string; description: string }>;
    education: Array<{ institution: string; field: string; endDate: string }>;
    languages: Array<{ name: string; proficiency: string }>;
    certifications: Array<{ name: string; issuer: string }>;
    links: Array<{ label: string; url: string }>;
  };

  assert.equal(normalized.headline, "Senior Architect");
  assert.equal(normalized.location, "Girne");
  assert.equal(normalized.summary, "Architect with ten years of experience.");
  assert.deepEqual(normalized.skills, ["Revit", "AutoCAD"]);
  assert.equal(normalized.experience[0]?.role, "Senior Architect");
  assert.equal(normalized.experience[0]?.organization, "Example Studio");
  assert.match(normalized.experience[0]?.description ?? "", /Project leadership/);
  assert.equal(normalized.education[0]?.institution, "Cyprus University");
  assert.equal(normalized.education[0]?.field, "Architecture");
  assert.equal(normalized.education[0]?.endDate, "2017");
  assert.equal(normalized.languages[0]?.name, "English");
  assert.equal(normalized.languages[0]?.proficiency, "C1");
  assert.equal(normalized.certifications[0]?.name, "LEED AP");
  assert.equal(normalized.certifications[0]?.issuer, "USGBC");
  assert.deepEqual(normalized.links, [{ label: "Portfolio", url: "https://example.com" }]);
});

test("scanned PDFs default to the supported Qwen vision model when no override is configured", async () => {
  const originalFetch = globalThis.fetch;
  const models: string[] = [];
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /api\.groq\.com/);
    const payload = JSON.parse(String(init?.body)) as {
      model: string;
      response_format: { type: string };
    };
    models.push(payload.model);
    assert.equal(payload.response_format.type, "json_object");
    return groqResponse(output);
  };

  try {
    const { draft, diagnostics } = await parseResumeWithFallback(
      makeFile("resume.pdf"),
      "",
      { groqApiKey: "test-groq-key" },
      ["data:image/jpeg;base64,dGVzdA=="],
    );

    assert.deepEqual(models, ["qwen/qwen3.8-27b"]);
    assert.equal(diagnostics.providerUsed, "groq-vision");
    assert.equal(draft?.headline, "Инженер-программист");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
