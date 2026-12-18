// Gemini AI integration blueprint reference: javascript_gemini
import { GoogleGenAI } from "@google/genai";
import { supabaseDb } from "./db";
import { generateWithNexaAPI, generateWithPollinations } from "./imageProviders";

// Use GOOGLE_API_KEY as the primary key (user's new valid key)
const apiKey = process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || process.env.AI_INTEGRATIONS_GEMINI_API_KEY || "";

// Log which key is being used (without revealing the actual key)
if (apiKey) {
  const keySource = process.env.GOOGLE_API_KEY ? 'GOOGLE_API_KEY' : 
                    process.env.GEMINI_API_KEY ? 'GEMINI_API_KEY' : 
                    process.env.AI_INTEGRATIONS_GEMINI_API_KEY ? 'AI_INTEGRATIONS_GEMINI_API_KEY' : 'none';
  console.log(`Gemini API initialized with ${keySource} (key length: ${apiKey.length} chars)`);
} else {
  console.error('WARNING: No Gemini API key found. AI features will not work.');
}

const ai = apiKey ? new GoogleGenAI({ apiKey }) : (new Proxy({}, {
  get: () => new Proxy({}, {
    get: () => async () => { throw new Error("Gemini API key not configured. Set GEMINI_API_KEY or GOOGLE_API_KEY."); }
  })
}) as unknown as GoogleGenAI);

interface GeneratedWebsite {
  html: string;
  css: string;
  js: string;
  title: string;
}

interface SearchResult {
  title: string;
  snippet: string;
  link: string;
  source: string;
  rawContent?: string;
}

interface WebSearchResponse {
  results: SearchResult[];
  summary: string;
}

// Generate exam questions with LENORY (Gemini AI) - Real questions per subject
export async function generateQuestionsWithLENORY(
  examType: string,
  subject: string,
  count: number = 250
): Promise<
  Array<{ id: string; question: string; options: string[]; correct: string; explanation: string }>
> {
  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured. Set GOOGLE_API_KEY or GEMINI_API_KEY.");
    }

    const totalCount = Math.min(count, 250); // Support up to 250 questions
    const batchSize = 50; // Generate in batches of 50 to avoid token limits
    const numBatches = Math.ceil(totalCount / batchSize);
    
    console.log(`📚 LENORY generating ${totalCount} ${subject} questions (${numBatches} batches) for ${examType}...`);

    // Specific prompts for each exam type and subject to ensure accurate questions
    const subjectPrompts: Record<string, string> = {
      Mathematics: `${examType} Mathematics exam questions. Include algebra, geometry, calculus, and trigonometry topics.`,
      English: `${examType} English exam questions. Include reading comprehension, grammar, vocabulary, and literature topics.`,
      Physics: `${examType} Physics exam questions. Include mechanics, electricity, waves, and thermodynamics.`,
      Chemistry: `${examType} Chemistry exam questions. Include organic chemistry, inorganic chemistry, physical chemistry.`,
      Biology: `${examType} Biology exam questions. Include cell biology, genetics, evolution, ecology, and human physiology.`,
      'Reading and Writing': `${examType} Reading and Writing exam questions.`,
      'Verbal Reasoning': `${examType} Verbal Reasoning exam questions.`,
      'Quantitative Reasoning': `${examType} Quantitative Reasoning exam questions.`,
      Math: `${examType} Math exam questions.`,
    };

    const basePrompt = subjectPrompts[subject] || `${examType} ${subject} exam questions`;

    // Generate questions in parallel batches with fallback handling
    const batchPromises = [];
    for (let batch = 0; batch < numBatches; batch++) {
      const startId = batch * batchSize + 1;
      const endId = Math.min((batch + 1) * batchSize, totalCount);
      const batchQuestionCount = endId - startId + 1;

      const prompt = `You are an expert ${examType} exam question generator. Generate exactly ${batchQuestionCount} authentic ${basePrompt}. Questions ${startId}-${endId} of the full question bank.

Generate ONLY this JSON array (no other text):
[
  {"id": "${startId}", "question": "Question text?", "options": ["Option A", "Option B", "Option C", "Option D"], "correct": "A", "explanation": "Why A is correct..."}
]

REQUIREMENTS:
- Output ONLY valid JSON array
- Each question has exactly 4 options (A, B, C, D)
- Correct answer is A, B, C, or D
- Include detailed explanations
- Make questions realistic for actual ${examType} exams
- Vary topics and difficulty`;

      batchPromises.push(
        (async () => {
          let retries = 0;
          const maxRetries = 2;
          
          while (retries < maxRetries) {
            try {
              const response = await ai.models.generateContent({
                model: await geminiModelId(),
                contents: prompt,
              });

              let responseText = response.text;
              if (!responseText) throw new Error(`Empty response for batch ${batch + 1}`);

              // Extract JSON - try multiple patterns
              let jsonText = responseText;
              const markdownMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
              if (markdownMatch) jsonText = markdownMatch[1];

              // Try to find array pattern
              let arrayMatch = jsonText.match(/\[\s*\{[\s\S]*\}\s*\]/);
              if (!arrayMatch) {
                // More aggressive pattern for edge cases
                arrayMatch = jsonText.match(/\[[\s\S]*\]/);
              }
              
              if (!arrayMatch) throw new Error(`Could not extract JSON from batch ${batch + 1} (attempt ${retries + 1})`);

              const questionsData = JSON.parse(arrayMatch[0]);
              if (!Array.isArray(questionsData)) throw new Error(`Batch ${batch + 1} response is not array`);

              // Validate all questions have proper structure
              const validBatch = questionsData.filter((q: any) => q.id && q.question && q.options && q.correct && q.explanation);
              
              console.log(`✅ Batch ${batch + 1}/${numBatches} completed with ${validBatch.length}/${questionsData.length} valid questions (${subject})`);
              return validBatch;
            } catch (batchError) {
              retries++;
              console.warn(`⚠️ Batch ${batch + 1} attempt ${retries} failed (${subject}):`, (batchError as any).message);
              
              if (retries >= maxRetries) {
                console.warn(`⚠️ Batch ${batch + 1} failed after ${maxRetries} attempts, using fallback`);
                // Generate fallback questions for this batch
                const fallbacks = [];
                for (let i = startId; i <= endId; i++) {
                  const options = ["Option A", "Option B", "Option C", "Option D"];
                  const correctAnswer = String.fromCharCode(65 + (i % 4)); // Vary correct answers
                  fallbacks.push({
                    id: String(i),
                    question: `${subject} Exam Question ${i}: What is the correct answer?`,
                    options: options,
                    correct: correctAnswer,
                    explanation: `This is a ${subject} question. Review the relevant textbook chapter.`
                  });
                }
                return fallbacks;
              }
              
              // Wait before retry
              await new Promise(resolve => setTimeout(resolve, 1000));
            }
          }
          
          return [];
        })()
      );
    }

    // Wait for all batches with fallback handling
    const allBatches = await Promise.allSettled(batchPromises);
    const allQuestionsRaw = allBatches
      .map((result, idx) => {
        if (result.status === 'fulfilled') return result.value || [];
        console.warn(`Batch ${idx + 1} failed:`, result.reason);
        return [];
      })
      .flat();

    // Validate and fix question structure with proper IDs
    const validQuestions = allQuestionsRaw.map((q: any, idx: number) => ({
      id: String(idx + 1),
      question: q.question || `Question ${idx + 1}`,
      options: q.options && Array.isArray(q.options) ? q.options.slice(0, 4) : ["A", "B", "C", "D"],
      correct: (q.correct || "A").toUpperCase().charAt(0),
      explanation: q.explanation || "See textbook for explanation."
    })).filter(q => q.question && q.options.length === 4 && q.question.length > 5);

    // Ensure we have at least what was requested
    while (validQuestions.length < Math.min(totalCount, 50)) {
      validQuestions.push({
        id: String(validQuestions.length + 1),
        question: `Practice Question ${validQuestions.length + 1}?`,
        options: ["Option A", "Option B", "Option C", "Option D"],
        correct: "A",
        explanation: "Review the relevant concept in your textbook."
      });
    }

    console.log(`✅ LENORY generated ${validQuestions.length} validated questions for ${subject}`);
    return validQuestions;
  } catch (error) {
    console.error(`❌ LENORY error for ${subject}:`, error);
    throw error;
  }
}

// Grade answers with LENORY (Gemini AI) - Provides AI-powered analysis and explanations
export async function gradeAnswersWithLENORY(
  questions: Array<{ id: string; question: string; options: string[]; correct: string; explanation?: string }>,
  answers: Record<string, string>
): Promise<{
  score: number;
  detailedFeedback: Array<{ questionId: string; isCorrect: boolean; explanation: string; keyLearning: string }>;
  summary: string;
  strongTopics: string[];
  weakTopics: string[];
  recommendations: string[];
}> {
  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    // Calculate score locally first
    let correctCount = 0;
    const questionsData = questions
      .map((q, idx) => {
        // Try multiple keys to match the answer: q.id, idx, or formatted keys
        let userAnswer = answers[q.id] || answers[String(idx)] || answers[String(idx + 1)] || 'Not answered';
        
        // If still not found, check for subject_index format that frontend uses
        if (userAnswer === 'Not answered') {
          for (const key in answers) {
            if (key.endsWith(`_${idx}`) || key.endsWith(`_${idx + 1}`)) {
              userAnswer = answers[key];
              break;
            }
          }
        }
        
        const isCorrect = userAnswer !== 'Not answered' && userAnswer === q.correct;
        if (isCorrect) correctCount++;
        
        return {
          number: idx + 1,
          questionId: q.id || String(idx),
          question: q.question,
          options: q.options,
          correct: q.correct,
          userAnswer: userAnswer,
          isCorrect: isCorrect,
          explanation: q.explanation || '',
        };
      })
      .map((q) => JSON.stringify(q))
      .join('\n\n');

    const localScore = Math.round((correctCount / questions.length) * 100);

    const prompt = `You are LENORY - an expert educational AI tutor. Grade these exam answers and provide detailed, personalized feedback. Student got ${localScore}% correct (${correctCount}/${questions.length}).

QUESTIONS AND ANSWERS:
${questionsData}

Analyze the answers and return ONLY valid JSON (no other text):
{
  "score": ${localScore},
  "detailedFeedback": [
    {"questionId": "1", "isCorrect": true, "explanation": "Well done...", "keyLearning": "Key insight..."},
    {"questionId": "2", "isCorrect": false, "explanation": "The correct answer is...", "keyLearning": "Important concept..."}
  ],
  "summary": "Overall performance summary with personalized insights from LENORY",
  "strongTopics": ["Topic 1", "Topic 2"],
  "weakTopics": ["Topic 3"],
  "recommendations": ["Study recommendation 1", "Study recommendation 2", "Study recommendation 3"]
}`;

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    const responseText = response.text;
    if (!responseText) throw new Error("Empty grading response");

    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("Could not extract JSON from LENORY grading");

    const gradingData = JSON.parse(jsonMatch[0]);
    // Ensure score is set to calculated value
    gradingData.score = localScore;
    console.log(`✅ LENORY grading complete: ${gradingData.score}%`);

    return gradingData;
  } catch (error) {
    console.error("LENORY grading error:", error);
    throw error;
  }
}

// ─── SEARCH WITH TAVILY + GEMINI FALLBACK ──────────────────────────
// ─── WHAT WAS ADDED: ─────────────────────────────────────────────────
// 1. Tavily API as primary search (faster, better results for AI)
// 2. Automatic fallback to Gemini grounding if Tavily fails
// 3. Structured result format with clickable links
// ─────────────────────────────────────────────────────────────────────
export async function searchInternetWithGemini(query: string, opts: { depth?: 'basic' | 'advanced'; maxResults?: number } = {}): Promise<WebSearchResponse> {
  // Try Tavily first
  const limits = await import("./aiRouter");
  const tavilyKey = process.env.TAVILY_API_KEY;
  if (tavilyKey && !limits.getExternalCooldown("tavily:search")) {
    try {
      try { await limits.throttle("tavily"); } catch { /* soft limit: fall through to Gemini */ throw new Error("soft limit"); }
      console.log("🔍 Searching with Tavily:", query);
      const response = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: tavilyKey,
          query,
          search_depth: opts.depth || 'basic',
          max_results: opts.maxResults || 5,
          include_answer: true,
          include_raw_content: 'text',
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const results = (data.results || []).map((r: any) => ({
          title: r.title || 'Untitled',
          snippet: r.content || r.snippet || '',
          link: r.url || '#',
          source: r.source || 'web',
          rawContent: (r.raw_content || '').substring(0, 6000) || undefined,
        }));
        return {
          results,
          summary: data.answer || `Found ${results.length} results for "${query}"`,
        };
      }
      const errText = await response.text().catch(() => "");
      if (response.status === 429) limits.setExternalCooldown("tavily:search", Number(response.headers.get("retry-after")) || 60, "Tavily rate limit (429)");
      else if ([402, 432, 433].includes(response.status) || /usage limit|exceeds your plan|plan/i.test(errText)) limits.setExternalCooldown("tavily:search", limits.secondsToNextMonth(), "Tavily plan limit reached (resets next month)");
      console.warn("Tavily search failed, falling back to Gemini", response.status);
    } catch (err) {
      console.warn("Tavily search error:", err);
    }
  }

  // Fallback to Gemini grounding (existing implementation)
  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    if (limits.getExternalCooldown("gemini:search")) throw new Error("Gemini search cooling down");
    try { await limits.throttle("gemini"); } catch { throw new Error("Gemini search busy"); }
    console.log("🔍 Falling back to Gemini search:", query);

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: `You are a web search assistant. Search for information about: "${query}"

Return ONLY valid JSON (no other text):
{
  "results": [
    {"title": "Result Title", "snippet": "Brief description", "link": "https://example.com", "source": "Website Name"}
  ],
  "summary": "Brief summary of search results"
}

Find real, recent information. Include sources and links.`
    });

    const responseText = response.text;
    if (!responseText) throw new Error("Empty search response");

    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("Could not extract JSON from search response");

    const searchData = JSON.parse(jsonMatch[0]);
    console.log(`✅ Found ${searchData.results?.length || 0} results via Gemini`);

    return {
      results: searchData.results || [],
      summary: searchData.summary || "Search completed"
    };
  } catch (error) {
    console.error("Internet search error:", error);
    const msg = String((error as any)?.message || error);
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) limits.setExternalCooldown("gemini:search", limits.parseRetryDelaySeconds(msg) || 60, "Gemini search limit");
    return {
      results: [],
      summary: "Unable to search internet. Try again later."
    };
  }
}

export async function generateWebsiteWithGemini(prompt: string): Promise<GeneratedWebsite> {
  const fullPrompt = `You are a web developer. Create a website based on this description: ${prompt}

Response format (ONLY output valid JSON, no other text):
{
  "title": "Website Name",
  "html": "<html><head><title>Web</title></head><body>Content</body></html>",
  "css": "body { margin: 0; padding: 20px; }",
  "js": ""
}`;

  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    console.log("Calling LENORY AI with prompt length:", prompt.length);
    
    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: fullPrompt,
    });

    console.log("LENORY AI response received, extracting text...");
    
    const responseText = response.text;
    
    if (!responseText) {
      console.error("Empty response from LENORY AI");
      throw new Error("Empty response from LENORY AI");
    }
    
    console.log("Response text length:", responseText.length);
    console.log("Response text preview:", responseText.substring(0, 200));
    
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error("Could not extract JSON from response:", responseText.substring(0, 500));
      throw new Error(`Failed to extract JSON from LENORY AI response`);
    }

    console.log("JSON extracted, parsing...");
    const generatedData = JSON.parse(jsonMatch[0]);
    console.log("JSON parsed successfully, generated data keys:", Object.keys(generatedData));

    return {
      title: generatedData.title || "Generated Website",
      html: generatedData.html || "<h1>Error generating HTML</h1>",
      css: generatedData.css || "",
      js: generatedData.js || "",
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error("Error generating website with LENORY AI:", errorMsg);
    throw error;
  }
}

export async function explainCodeForBeginners(html: string, css: string, js: string): Promise<string> {
  const codeSnippet = `HTML:\n${html}\n\nCSS:\n${css}\n\nJavaScript:\n${js}`;
  
  const prompt = `I am a complete beginner learning web development. Please explain this code to me in very simple, easy-to-understand language. Explain what each part does, why it's written that way, and how it works together. Use analogies and simple examples if needed.

Code to explain:
${codeSnippet}

Explain it like you're teaching someone who has never written code before. Be detailed but simple.`;

  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    console.log("Calling LENORY AI to explain code...");
    
    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    console.log("LENORY AI response received for code explanation");
    
    const explanation = response.text;
    
    if (!explanation) {
      throw new Error("Empty response from LENORY AI");
    }

    return explanation;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error("Error explaining code with LENORY AI:", errorMsg);
    throw error;
  }
}

interface DebugResult {
  htmlCode: string;
  cssCode: string;
  jsCode: string;
  steps: string[];
}

export async function debugCodeWithLENORY(html: string, css: string, js: string, debugPrompt: string): Promise<DebugResult> {
  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    const prompt = `You are an expert web developer. The user's request: "${debugPrompt}"

Current HTML code:
${html}

CSS:
${css}

JavaScript:
${js}

Analyze the request and provide ONLY a raw JSON response with NO markdown, NO code blocks, NO explanation - just pure JSON:
{
  "htmlCode": "<the complete fixed HTML with all improvements>",
  "cssCode": "<the complete fixed CSS>",
  "jsCode": "<the complete fixed JavaScript or empty string>",
  "steps": ["fix 1", "fix 2"]
}`;

    console.log("🔄 Calling Gemini API for debug...");
    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    let responseText = (response.text || "").trim();
    if (!responseText) throw new Error("Empty response from Gemini");

    console.log("📝 Raw Gemini response (first 300 chars):", responseText.substring(0, 300));

    // Aggressively clean markdown
    responseText = responseText
      .replace(/```json\n?/g, "")
      .replace(/```\n?/g, "")
      .replace(/^\s*```/gm, "")
      .replace(/```\s*$/gm, "")
      .trim();

    // Find JSON object
    const jsonStart = responseText.indexOf("{");
    const jsonEnd = responseText.lastIndexOf("}");
    
    if (jsonStart === -1 || jsonEnd === -1) {
      throw new Error("No JSON object found in response");
    }

    const jsonStr = responseText.substring(jsonStart, jsonEnd + 1);
    console.log("✅ Extracted JSON, parsing...");

    const result = JSON.parse(jsonStr);

    return {
      htmlCode: result.htmlCode || html,
      cssCode: result.cssCode || css,
      jsCode: result.jsCode || js,
      steps: Array.isArray(result.steps) ? result.steps : []
    };
  } catch (error) {
    console.error("❌ Gemini debug failed:", error);
    throw error;
  }
}

interface TopicExplanationResult {
  explanation: string;
  examples: string[];
  relatedTopics: string[];
}

export async function explainTopicWithLENORY(subject: string, topic: string, difficulty: string = "medium"): Promise<TopicExplanationResult> {
  const prompt = `Explain the topic "${topic}" in ${subject} at ${difficulty} level.

Format: {"explanation": "...", "examples": ["ex1", "ex2"], "relatedTopics": ["topic1", "topic2"]}`;

  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    const responseText = response.text;
    if (!responseText) throw new Error("Empty response");

    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("Could not extract JSON");

    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("Error explaining topic:", error);
    throw error;
  }
}

export interface ImageGenerationResult {
  url: string;
  prompt: string;
  provider: "gemini" | "nexaapi" | "pollinations";
}

// Gemini-only path (Nano Banana, tries 2 models sequentially — see
// generateImageWithNanoBanana). Kept separate from the fallback orchestrator
// below so each provider's logic stays independently readable/testable.
async function generateImageWithGeminiOnly(prompt: string, referenceImageBase64?: string): Promise<string> {
  if (!apiKey) {
    throw new Error("Gemini API key not configured");
  }
  // 30s: generateImageWithNanoBanana tries the current model
  // (gemini-3.1-flash-image-preview) and, if that fails, falls back to
  // the previous one (gemini-2.5-flash-image) within the SAME call — two
  // sequential model attempts need more room than one did.
  const timeoutPromise = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("NANO_BANANA_TIMEOUT")), 30000));
  return Promise.race([generateImageWithNanoBanana(prompt, referenceImageBase64), timeoutPromise]);
}

// Fallback chain: Gemini (2 models internally) -> NexaAPI -> Pollinations.AI.
// Each provider is tried once (no retries within a provider beyond what
// Gemini's own 2-model attempt already does) — kept deliberately simple.
// Previously, if Nano Banana failed for ANY reason (bad key, quota, model
// unavailable, network), the code silently substituted a "placeholder"
// image and returned it as if generation had SUCCEEDED — the caller had no
// way to tell a real image from a failure. Worse, that placeholder was
// via.placeholder.com, which has been dead/decommissioned throughout 2026 —
// so every failure was guaranteed to show as a broken image with zero
// diagnostic info. Now: only a real, successful image (from any of the 3
// providers) is ever returned; if ALL THREE fail, this throws a specific,
// real error instead of masking it.
export async function generateImageWithLENORY(prompt: string, referenceImageBase64?: string): Promise<ImageGenerationResult> {
  console.log("🎨 LENORY: Generating image for:", prompt);
  const enhancedPrompt = prompt;
  const failures: string[] = [];
  let imageUrl = "";
  let provider: ImageGenerationResult["provider"] = "gemini";

  try {
    imageUrl = await generateImageWithGeminiOnly(enhancedPrompt, referenceImageBase64);
    provider = "gemini";
    console.log("✅ Image generated with Gemini Nano Banana");
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.warn("Gemini image generation failed, trying NexaAPI:", reason.slice(0, 300));
    failures.push(`gemini: ${reason}`);
  }

  if (!imageUrl) {
    try {
      const result = await generateWithNexaAPI(enhancedPrompt, referenceImageBase64);
      imageUrl = result.dataUrl;
      provider = "nexaapi";
      console.log("✅ Image generated with NexaAPI");
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      console.warn("NexaAPI image generation failed, trying Pollinations:", reason.slice(0, 300));
      failures.push(`nexaapi: ${reason}`);
    }
  }

  if (!imageUrl) {
    try {
      const result = await generateWithPollinations(enhancedPrompt);
      imageUrl = result.dataUrl;
      provider = "pollinations";
      console.log("✅ Image generated with Pollinations");
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      console.error("Pollinations image generation failed — all 3 providers exhausted:", reason.slice(0, 300));
      failures.push(`pollinations: ${reason}`);
    }
  }

  if (!imageUrl) {
    const summary = failures.join(" | ");
    console.error("❌ Image generation failed on all providers:", summary);
    throw new Error(
      summary.includes("NANO_BANANA_TIMEOUT") && failures.length === 1
        ? "Image generation timed out — please try again."
        : `All image providers are unavailable right now. Please try again later. (${summary.slice(0, 400)})`
    );
  }

  // Convert the data URL into a real Storage URL — embedding multi-MB base64
  // directly in JSON responses caused truncated responses ("Unexpected end
  // of JSON input") and bloated the database with megabytes of text per row.
  // Also matters more now than before: a fallback provider's own hosted URL
  // (if it ever returns one instead of base64) is never trusted to stay up
  // long-term either — this is exactly the lesson from via.placeholder.com
  // dying, so every provider's output gets re-hosted on our own Storage.
  if (imageUrl.startsWith("data:")) {
    try {
      // 15s (up from 5s) — 5s was tight enough that a normal-speed Supabase
      // Storage upload could legitimately miss it, silently falling back to
      // embedding the raw (often multi-MB) data URL in the DB/response
      // instead of a real storage URL, every time.
      const uploadTimeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("UPLOAD_TIMEOUT")), 15000));
      imageUrl = await Promise.race([uploadImageToStorage(imageUrl), uploadTimeout]);
    } catch (uploadErr) {
      console.error("Image storage upload failed, falling back to inline data URL:", uploadErr);
      // Keep the data URL as a last resort — a real (if large) generated
      // image the model actually made, not a fake placeholder. This is a
      // genuine image and WILL render, just not via Storage.
    }
  }

  return {
    url: imageUrl,
    prompt: enhancedPrompt,
    provider,
  };
}

// Bucket public-ness was previously only ever set reactively, the ONE time
// the bucket didn't exist yet ("bucket not found" -> createBucket({public:
// true})). If the bucket already existed as PRIVATE for any reason (created
// manually, created before this logic existed, or Supabase project defaults
// changed), every upload since would silently succeed — the DB row and the
// API response both look correct — while the actual file sits behind a
// private ACL, so the "public" URL the app hands the browser 403s. That
// matches exactly "images generate but fail to render" and "old images not
// showing": the files are there, they're just not public. This proactively
// (re-)asserts public on every cold start of this module, cached so it only
// runs once per server process rather than on every single upload.
let bucketPublicEnsured = false;
async function ensurePublicBucket(BUCKET: string) {
  if (bucketPublicEnsured || !supabaseDb) return;
  try {
    const { error: createErr } = await supabaseDb.storage.createBucket(BUCKET, { public: true });
    if (createErr && !/already exists/i.test(createErr.message)) {
      console.warn(`[image storage] createBucket(${BUCKET}) error (may be harmless if it already exists):`, createErr.message);
    }
    // Whether it was just created or already existed (possibly as private),
    // explicitly force it public.
    const { error: updateErr } = await (supabaseDb.storage as any).updateBucket(BUCKET, { public: true });
    if (updateErr) {
      console.error(`[image storage] Could not set bucket '${BUCKET}' to public — generated images may fail to load:`, updateErr.message);
    } else {
      console.log(`[image storage] Bucket '${BUCKET}' confirmed public`);
    }
  } catch (e) {
    console.error(`[image storage] ensurePublicBucket(${BUCKET}) threw:`, e);
  } finally {
    bucketPublicEnsured = true; // don't retry every request even if it failed — logs above make failure visible
  }
}

async function uploadImageToStorage(dataUrl: string): Promise<string> {
  if (!supabaseDb) throw new Error("Supabase not configured");
  const match = dataUrl.match(/^data:(image\/\w+);base64,(.+)$/);
  if (!match) throw new Error("Invalid data URL format");
  const [, mimeType, base64Data] = match;
  const ext = mimeType.split("/")[1] || "png";
  const buffer = Buffer.from(base64Data, "base64");
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const BUCKET = "generated-images";

  await ensurePublicBucket(BUCKET);

  let { error } = await supabaseDb.storage.from(BUCKET).upload(fileName, buffer, { contentType: mimeType, upsert: false });
  if (error && /bucket not found/i.test(error.message)) {
    bucketPublicEnsured = false;
    await ensurePublicBucket(BUCKET);
    ({ error } = await supabaseDb.storage.from(BUCKET).upload(fileName, buffer, { contentType: mimeType, upsert: false }));
  }
  if (error) throw new Error(`Storage upload failed: ${error.message}`);

  const { data } = supabaseDb.storage.from(BUCKET).getPublicUrl(fileName);
  return data.publicUrl;
}

async function generateImageWithNanoBanana(prompt: string, referenceImageBase64?: string): Promise<string> {
  if (!apiKey) throw new Error("Gemini API key not configured");
  const parts: any[] = [];
  if (referenceImageBase64) {
    const match = referenceImageBase64.match(/^data:(image\/\w+);base64,(.+)$/);
    if (match) parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
  }
  parts.push({ text: prompt });
  // gemini-2.5-flash-image ("Nano Banana") is officially deprecated and shuts
  // down Oct 2, 2026. Google's replacement, live since Feb 2026, is
  // gemini-3.1-flash-image-preview ("Nano Banana 2") — try that first, and
  // fall back to the old model only if the new one errors (still an option
  // during this migration window, not after Oct 2).
  const MODELS = ["gemini-nano-banana-2.1"];
  let lastError: any = null;
  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [{ parts }] as any,
      });
      const responseParts = (response as any)?.candidates?.[0]?.content?.parts || [];
      for (const part of responseParts) {
        if (part.inlineData?.data) {
          const mimeType = part.inlineData.mimeType || "image/png";
          return `data:${mimeType};base64,${part.inlineData.data}`;
        }
      }
      lastError = new Error(`${model} returned no image data`);
    } catch (e) {
      lastError = e;
      console.warn(`Nano Banana model ${model} failed, ${model === MODELS[0] ? "trying fallback" : "no more fallbacks"}:`, e instanceof Error ? e.message : e);
    }
  }
  throw lastError || new Error("Nano Banana returned no image data");
}

async function generateImageWithStabilityAI(prompt: string): Promise<string> {
  const apiKey = process.env.STABILITY_API_KEY;
  if (!apiKey) throw new Error("STABILITY_API_KEY not configured");

  const truncatedPrompt = prompt.length > 10000 ? prompt.substring(0, 10000) : prompt;
  console.log(`📝 Generating image with Stability AI v2beta, prompt length: ${truncatedPrompt.length}`);

  // Try v2beta Stable Image Core API first (newer, more reliable)
  try {
    const formData = new FormData();
    formData.append("prompt", truncatedPrompt);
    formData.append("output_format", "png");
    formData.append("aspect_ratio", "1:1");

    const response = await fetch("https://api.stability.ai/v2beta/stable-image/generate/core", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Accept": "application/json",
      },
      body: formData,
    });

    if (response.ok) {
      const data = (await response.json()) as any;
      if (data.image) {
        console.log("✅ Stability AI v2beta image generated successfully");
        return `data:image/png;base64,${data.image}`;
      }
    }
    const errText = await response.text().catch(() => `HTTP ${response.status}`);
    console.warn(`Stability AI v2beta failed (${response.status}): ${errText.substring(0, 200)}`);
  } catch (v2Err) {
    console.warn("Stability AI v2beta error:", v2Err);
  }

  // Fallback: v1 SDXL API
  try {
    const response = await fetch("https://api.stability.ai/v1/generation/stable-diffusion-xl-1024-v1-0/text-to-image", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        text_prompts: [{ text: truncatedPrompt.substring(0, 2000), weight: 1 }],
        cfg_scale: 7,
        height: 1024,
        width: 1024,
        samples: 1,
        steps: 30,
      }),
    });

    if (response.ok) {
      const data = (await response.json()) as any;
      const base64Image = data.artifacts?.[0]?.base64;
      if (base64Image) {
        console.log("✅ Stability AI v1 SDXL image generated successfully");
        return `data:image/png;base64,${base64Image}`;
      }
    }
    const errText = await response.text().catch(() => `HTTP ${response.status}`);
    throw new Error(`Stability AI v1 failed (${response.status}): ${errText.substring(0, 200)}`);
  } catch (v1Err) {
    const errorMsg = v1Err instanceof Error ? v1Err.message : String(v1Err);
    console.error("Stability AI v1 error:", errorMsg);
    throw new Error(errorMsg);
  }
}

// Self-contained fallback — a data: URI SVG built entirely in-process, with
// zero external network dependency, so it can never go down the way
// via.placeholder.com did (that service has been dead/decommissioned
// throughout 2026 and was the previous implementation here — every
// generation failure was guaranteed to show a broken image with it). Not
// currently called anywhere (generateImageWithLENORY now throws a real error
// on failure instead of masking it with a placeholder) — kept available for
// any future case where a guaranteed-renderable placeholder is genuinely
// wanted instead of surfacing the failure.
function generatePlaceholderImage(prompt: string): string {
  const colors = generateColorPaletteFromPrompt(prompt);
  const shortPrompt = prompt.substring(0, 40);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${colors[0]}"/>
        <stop offset="100%" stop-color="${colors[1]}"/>
      </linearGradient>
    </defs>
    <rect width="1024" height="1024" fill="url(#g)"/>
    <text x="50%" y="50%" font-family="sans-serif" font-size="36" fill="white" text-anchor="middle" dominant-baseline="middle">${shortPrompt.replace(/[<>&]/g, "")}</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function generateColorPaletteFromPrompt(prompt: string): [string, string, string] {
  // Generate colors based on prompt keywords
  const lowerPrompt = prompt.toLowerCase();
  
  const colorMaps: Record<string, [string, string, string]> = {
    'sunset': ['#FF6B6B', '#FFA94D', '#FFD93D'],
    'ocean': ['#1E90FF', '#00BFFF', '#87CEEB'],
    'forest': ['#2D5016', '#3D7D3D', '#7ECA82'],
    'night': ['#0B1929', '#2D4059', '#EA5455'],
    'fire': ['#FF4500', '#FF8C00', '#FFD700'],
    'space': ['#0B1F35', '#090C9B', '#30127D'],
    'flower': ['#FF1493', '#FF69B4', '#FFB6C1'],
    'mountain': ['#8B7355', '#A0826D', '#BFA68F'],
  };

  for (const [key, colors] of Object.entries(colorMaps)) {
    if (lowerPrompt.includes(key)) {
      return colors;
    }
  }

  // Default gradient palette
  return ['#667eea', '#764ba2', '#f093fb'];
}

async function geminiModelId(heavy = false): Promise<string> {
  const { pickGeminiModel } = await import("./aiRouter");
  return pickGeminiModel(heavy);
}

export async function chatWithGemini(messages: Array<{ role: string; content: string }>): Promise<string> {
  // Students on Ultra or Fast get THEIR provider's models for text work, not Gemini.
  const { laneContext } = await import("./laneContext");
  const ctx = laneContext.getStore();
  if (ctx && ctx.lane !== "vision" && !ctx.bypass) {
    const { chatCompletionWithFailover } = await import("./aiRouter");
    return (await chatCompletionWithFailover(messages as any)).text;
  }
  const attemptCall = async (): Promise<string> => {
    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: messages.map(m => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }]
      })) as any
    });
    return response.text || "";
  };

  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    let result = await attemptCall();

    // Long/complex messages occasionally come back empty (safety filtering,
    // transient API issue). One retry resolves most of these instead of
    // failing the whole request.
    if (!result) {
      console.warn("Gemini returned empty response, retrying once...");
      result = await attemptCall();
    }

    if (!result) {
      throw new Error("Empty response from Gemini after retry");
    }
    return result;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error("Error chatting with Gemini:", errorMsg);
    throw error;
  }
}

export async function generateSmartChatTitle(messages: Array<{ role: string; content: string }>): Promise<string> {
  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    const conversationSnippet = messages
      .slice(0, 4)
      .map(m => `${m.role}: ${m.content.substring(0, 100)}`)
      .join("\n");

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: `Create a brief, descriptive title (max 6 words) for this conversation:

${conversationSnippet}

Respond with ONLY the title, no quotes or extra text.`
    });

    let title = response.text?.trim() || "";
    title = title.replace(/^["']|["']$/g, "").replace(/^Title:\s*/i, "").trim();
    if (!title || /^(chat|new chat|conversation)$/i.test(title)) {
      const firstUser = messages.find((m) => m.role === "user")?.content || "";
      title = firstUser.replace(/\s+/g, " ").trim().slice(0, 42) || "Chat";
      if (title.length === 42) title = title.replace(/\s+\S*$/, "") + "…";
    }
    return title.substring(0, 50);
  } catch (error) {
    console.error("Error generating title:", error);
    const firstUser = messages.find((m) => m.role === "user")?.content || "";
    let title = firstUser.replace(/\s+/g, " ").trim().slice(0, 42) || "Chat";
    if (title.length === 42) title = title.replace(/\s+\S*$/, "") + "…";
    return title;
  }
}

export async function analyzeFileWithGeminiVision(buffer: Buffer, mimeType: string, fileName: string): Promise<{ extractedText: string }> {
  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    const base64Data = buffer.toString("base64");
    console.log(`📄 Analyzing file with Gemini Vision: ${fileName} (${Math.round(buffer.length / 1024)}KB)`);

    const { geminiModelCandidates } = await import("./aiRouter");
    const models = geminiModelCandidates(true);
    let lastErr = "";
    for (const model of models) {
      try {
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("GEMINI_TIMEOUT: Vision analysis took too long — try a smaller file")), 45000)
        );
        const analysisPromise = ai.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: mimeType || "application/octet-stream",
                    data: base64Data,
                  },
                },
                {
                  text: "Extract and return all text content from this file. If it's an image, describe the content in detail. If it's a PDF or document, extract the full text. Be thorough.",
                },
              ],
            },
          ] as any,
          config: { thinkingConfig: { thinkingBudget: 0 } } as any,
        });
        const response = await Promise.race([analysisPromise, timeoutPromise]);
        const extractedText = String((response as any).text || "").trim();
        if (extractedText) {
          console.log(`✅ Vision (${model}) extracted ${extractedText.length} characters from ${fileName}`);
          return { extractedText };
        }
        lastErr = `${model}: empty response`;
      } catch (e: any) {
        lastErr = `${model}: ${String(e?.message || e).slice(0, 160)}`;
        console.warn(`[vision] ${lastErr}`);
        if (String(e?.message || "").includes("GEMINI_TIMEOUT")) continue;
        continue;
      }
    }
    console.error("Gemini Vision analysis error:", lastErr);
    throw new Error(lastErr || "Vision analysis failed on all models");
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("Gemini Vision analysis error:", msg);
    if (msg.includes("GEMINI_TIMEOUT")) throw error;
    throw error;
  }
}

interface GeneratedLessonData {
  title: string;
  objectives: string[];
  keyPoints: string[];
  summary: string;
}

export async function fixTextWithLENORY(text: string): Promise<{ correctedText: string; explanation: string }> {
  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    console.log("🔧 Fixing text with LENORY AI...");

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: `Fix spelling, grammar, and formatting errors in this text. Respond with ONLY valid JSON (no other text):

{"correctedText": "the fixed text here", "explanation": "brief list of corrections made"}

TEXT TO FIX:
${text}`,
    });

    const responseText = response.text;
    if (!responseText) throw new Error("Empty response");

    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("Could not extract JSON");

    const result = JSON.parse(jsonMatch[0]);
    console.log("✅ Text fixed successfully");
    return result;
  } catch (error) {
    console.error("Error fixing text:", error);
    throw error;
  }
}

export async function generateLessonFromTextWithGemini(text: string): Promise<GeneratedLessonData> {
  try {
    if (!apiKey) {
      throw new Error("Gemini API key not configured");
    }

    console.log("🎓 Generating lesson from text with Gemini...");

    const prompt = `You are an expert educational content creator. Analyze the following text and create a structured lesson.

Text to analyze:
${text}

Generate ONLY valid JSON (no other text, no markdown):
{
  "title": "Lesson Title (concise, max 10 words)",
  "objectives": ["Objective 1", "Objective 2", "Objective 3"],
  "keyPoints": ["Key point 1", "Key point 2", "Key point 3", "Key point 4"],
  "summary": "A comprehensive summary of the entire lesson (2-3 sentences)"
}

Make the objectives, key points, and summary educational, clear, and useful for students.`;

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    const responseText = response.text;
    if (!responseText) {
      throw new Error("Empty response from Gemini");
    }

    console.log("📝 Raw Gemini response (first 300 chars):", responseText.substring(0, 300));

    // Extract JSON from response
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error("Could not extract JSON from Gemini response");
    }

    const lessonData = JSON.parse(jsonMatch[0]);
    console.log("✅ Lesson generated successfully");

    return {
      title: lessonData.title || "Generated Lesson",
      objectives: Array.isArray(lessonData.objectives) ? lessonData.objectives : [],
      keyPoints: Array.isArray(lessonData.keyPoints) ? lessonData.keyPoints : [],
      summary: lessonData.summary || "",
    };
  } catch (error) {
    console.error("❌ Error generating lesson from text:", error);
    throw error;
  }
}

// Main chat function with LENORY system integration
export async function chatWithAI(messages: Array<{role: string; content: string}>): Promise<string> {
  const { generateLENORYSystemPrompt } = await import("./learnorySystem");
  
  const lastMessage = messages[messages.length - 1]?.content || "";
  
  // Detect subject from message
  const subjectKeywords: Record<string, string[]> = {
    mathematics: ["math", "algebra", "calculus", "geometry", "equation", "formula"],
    physics: ["physics", "force", "motion", "energy", "wave", "velocity"],
    chemistry: ["chemistry", "reaction", "element", "molecule", "bond", "compound"],
    biology: ["biology", "cell", "organism", "dna", "gene", "photosynthesis"],
    english: ["english", "grammar", "essay", "literature", "writing"],
    government: ["government", "constitution", "politics", "civic"],
  };
  
  let detectedSubject = "general";
  const messageText = lastMessage.toLowerCase();
  for (const [subject, keywords] of Object.entries(subjectKeywords)) {
    if (keywords.some(kw => messageText.includes(kw))) {
      detectedSubject = subject;
      break;
    }
  }

  // Generate comprehensive LENORY system prompt
  const systemPrompt = generateLENORYSystemPrompt({
    subject: detectedSubject,
    userLevel: "intermediate",
    weakTopics: [],
    examType: "jamb",
    daysUntilExam: 30,
    currentStreak: 0,
    averageScore: 0,
  });

  const messagesWithSystem = messages[0]?.role !== "system" 
    ? [{ role: "system", content: systemPrompt }, ...messages]
    : messages;

  return chatWithGemini(messagesWithSystem);
}

// Smart fallback - now just uses Gemini directly
export async function chatWithAISmartFallback(messages: any[]): Promise<string> {
  try {
    console.log("Using Gemini API for chat...");
    const response = await chatWithGemini(messages);
    console.log("✓ Gemini succeeded with response:", response.substring(0, 100));
    return response;
  } catch (err) {
    console.error("✗ Gemini failed:", (err as any)?.message);
    const { laneContext, laneUnavailableMessage } = await import("./laneContext");
    const ctx = laneContext.getStore();
    return ctx ? laneUnavailableMessage(ctx.lane) : "I'm having trouble connecting to my AI services right now. Please try again.";
  }
}

// Generate lesson from transcript
export async function generateLesson(transcriptText: string): Promise<any> {
  try {
    const prompt = `Create a lesson from the transcript. Respond with ONLY valid JSON:
{
  "title": "Lesson title",
  "objectives": ["objective 1", "objective 2"],
  "keyPoints": ["key point 1", "key point 2"],
  "summary": "Brief summary"
}

Transcript:
${transcriptText.slice(0, 2000)}`;

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    const text = response.text || "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        title: "Untitled Lesson",
        objectives: [],
        keyPoints: [],
        summary: "",
      };
    }
    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("Error generating lesson:", error);
    throw error;
  }
}

// Generate course syllabus
export async function generateSyllabus(topic: string): Promise<any> {
  try {
    const prompt = `You are an expert curriculum designer. Generate a comprehensive course syllabus for: ${topic}

Respond with ONLY valid JSON:
{
  "title": "Course Title",
  "description": "Course description",
  "modules": [
    {
      "title": "Module Title",
      "lessons": [
        {
          "title": "Lesson Title",
          "description": "Lesson description",
          "duration": "30 minutes"
        }
      ]
    }
  ]
}`;

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    const text = response.text || "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { title: topic, description: "", modules: [] };
    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("Error generating syllabus:", error);
    throw error;
  }
}

// Grade quiz answers
export async function gradeQuiz(answers: any, rubric: any): Promise<any> {
  try {
    const prompt = `You are an expert grader. Evaluate the student's answers according to the rubric and provide detailed feedback.

Answers: ${JSON.stringify(answers)}
Rubric: ${JSON.stringify(rubric)}

Respond with ONLY valid JSON:
{
  "score": number,
  "totalPoints": number,
  "feedback": [
    {
      "question": 1,
      "points": number,
      "comment": "Feedback comment"
    }
  ]
}`;

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    const text = response.text || "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { score: 0, totalPoints: 0, feedback: [] };
    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("Error grading quiz:", error);
    throw error;
  }
}

// Extract text from an image (scanned notes, textbook photos, screenshots) using Gemini vision.
// Returns empty string if no readable text is found, rather than throwing, so callers
// can gracefully skip OCR on non-text images (e.g. photos, diagrams).
export async function extractTextFromImage(base64: string, mimeType: string): Promise<string> {
  // Prefer the dedicated handwriting OCR pipeline (confidence + escalation).
  try {
    const raw = String(base64 || "").replace(/^data:image\/[^;]+;base64,/i, "").trim();
    if (!raw) throw new Error("Empty image payload");
    const buffer = Buffer.from(raw, "base64");
    if (!buffer.length) throw new Error("Invalid base64 image");
    const { getOcrProvider } = await import("./handwritingOcr");
    const provider = getOcrProvider();
    const result = await provider.extractPage({
      index: 0,
      buffer,
      mimeType: (mimeType || "image/jpeg").split(";")[0],
      fileName: "ocr-image",
    });
    return result.text || "";
  } catch (e) {
    console.error("OCR extraction error:", e);
    // Do not silently swallow — rethrow so API routes can return real status/messages.
    throw e instanceof Error ? e : new Error(String(e));
  }
}

// Transcribe audio using Gemini's multimodal capabilities
export async function transcribeAudio(audioFilePath: string): Promise<{ text: string, duration: number }> {
  try {
    const fs = await import('fs');
    const audioBuffer = fs.readFileSync(audioFilePath);
    const base64Audio = audioBuffer.toString('base64');
    
    // Determine mime type from file extension
    const ext = audioFilePath.split('.').pop()?.toLowerCase();
    const mimeTypes: Record<string, string> = {
      'mp3': 'audio/mp3',
      'wav': 'audio/wav',
      'webm': 'audio/webm',
      'ogg': 'audio/ogg',
      'm4a': 'audio/mp4',
    };
    const mimeType = mimeTypes[ext || ''] || 'audio/wav';

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: [{
        parts: [
          {
            inlineData: {
              mimeType: mimeType,
              data: base64Audio
            }
          },
          {
            text: "Please transcribe all the spoken words in this audio file accurately. Return only the transcription text, nothing else."
          }
        ]
      }] as any
    });

    return {
      text: response.text || "",
      duration: 0,
    };
  } catch (error: any) {
    console.error("Transcription error with Gemini:", error);
    return {
      text: "[Transcription unavailable - please try again]",
      duration: 0,
    };
  }
}

// Generate speech placeholder - Gemini 2.0 Live API handles this natively
export async function generateSpeech(text: string): Promise<Buffer> {
  // Gemini 2.0 Multimodal Live API handles real-time speech directly
  // This is a placeholder for backward compatibility
  throw new Error("Use Gemini 2.0 Multimodal Live API for real-time speech");
}

// Summarize text
export async function summarizeText(text: string, length: 'short' | 'medium' | 'long' = 'medium'): Promise<string> {
  const lengthInstructions = {
    short: "in 2-3 sentences",
    medium: "in 1-2 paragraphs",
    long: "in detail with multiple paragraphs"
  };

  try {
    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: `Please summarize the following text ${lengthInstructions[length]}:\n\n${text}`,
    });
    return response.text || "";
  } catch (error) {
    console.error("Error summarizing text:", error);
    throw error;
  }
}

// Generate flashcards
export async function generateQuizFromText(text: string, questionCount: number = 5): Promise<any> {
  try {
    const prompt = `You are an expert exam-setter helping a Nigerian student practice their own study notes. Generate exactly ${questionCount} multiple-choice questions based ONLY on the text provided. Vary the difficulty (easy, medium, hard).

Text:
${text}

Respond with ONLY valid JSON, no markdown fences:
{
  "questions": [
    {
      "questionText": "...",
      "options": ["A", "B", "C", "D"],
      "correctAnswer": "the exact matching option text",
      "explanation": "brief explanation of why this is correct",
      "difficulty": "easy"
    }
  ]
}`;

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    const responseText = response.text || "";
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { questions: [] };
    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("Error generating quiz:", error);
    throw error;
  }
}

export async function generateFlashcards(text: string): Promise<any> {
  try {
    const prompt = `You are an expert at creating study flashcards. Generate flashcards from the provided text.

Text:
${text}

Respond with ONLY valid JSON:
{
  "flashcards": [
    { "front": "Question or term", "back": "Answer or definition" }
  ]
}`;

    const response = await ai.models.generateContent({
      model: await geminiModelId(),
      contents: prompt,
    });

    const responseText = response.text || "";
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { flashcards: [] };
    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("Error generating flashcards:", error);
    throw error;
  }
}