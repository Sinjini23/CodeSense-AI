
import 'dotenv/config'

const apiKey = process.env.GEP_API_KEY
const baseUrl = (
  process.env.GEP_BASE_URL ??
  'https://openai.generative.engine.capgemini.com/v1'
).replace(/\/+$/, '')
const model = process.env.GEP_MODEL ?? 'amazon.nova-pro-v1:0'

if (!apiKey) {
  throw new Error(
    'GEP_API_KEY is missing. Add it to your project-root .env file.',
  )
}

export interface InterviewQuestion {
  question: string
  expectedTopics: string[]
}

export interface InterviewEvaluation {
  score: number
  feedback: string
  strengths: string[]
  improvements: string[]
  modelAnswer: string
}

async function generateJSON<T>(prompt: string): Promise<T> {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content:
            'You are an expert technical interviewer. Follow the user instructions and return only valid JSON without Markdown fences.',
        },
        {
          role: 'user',
          content: prompt,
        },
      ],
      temperature: 0.2,
      max_tokens: 2000,
      stream: false,
    }),
  })

  if (!response.ok) {
    const errorBody = await response.text()
    throw new Error(
      `GEP interview request failed (${response.status}): ${errorBody.slice(0, 500)}`,
    )
  }

  const result: unknown = await response.json()

  if (
    typeof result !== 'object' ||
    result === null ||
    !('choices' in result) ||
    !Array.isArray(result.choices)
  ) {
    throw new Error('GEP returned an invalid chat completion response.')
  }

  const firstChoice: unknown = result.choices[0]

  if (
    typeof firstChoice !== 'object' ||
    firstChoice === null ||
    !('message' in firstChoice) ||
    typeof firstChoice.message !== 'object' ||
    firstChoice.message === null ||
    !('content' in firstChoice.message) ||
    typeof firstChoice.message.content !== 'string'
  ) {
    throw new Error('GEP returned an empty or invalid response.')
  }

  const text = firstChoice.message.content
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()

  if (!text) {
    throw new Error('GEP returned an empty response.')
  }

  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error('GEP returned invalid JSON for the interview request.')
  }
}

export async function generateInterviewQuestion(
  topic: string,
  difficulty: string,
  previousQuestions: string[] = [],
): Promise<InterviewQuestion> {
  const prompt = `
You are a technical interviewer for software developer candidates.

Generate ONE original interview question.
Topic: ${topic}
Difficulty: ${difficulty}
Previously asked questions: ${JSON.stringify(previousQuestions)}

Avoid repeating previous questions.
Return only JSON with this structure:
{
  "question": "The interview question",
  "expectedTopics": ["concept 1", "concept 2"]
}
`

  const result = await generateJSON<InterviewQuestion>(prompt)

  if (
    typeof result.question !== 'string' ||
    !Array.isArray(result.expectedTopics) ||
    !result.expectedTopics.every((item) => typeof item === 'string')
  ) {
    throw new Error('GEP returned an invalid interview question.')
  }

  return result
}

export async function evaluateInterviewAnswer(
  topic: string,
  difficulty: string,
  question: string,
  answer: string,
): Promise<InterviewEvaluation> {
  const prompt = `
You are an experienced technical interviewer.

Evaluate the candidate's answer fairly.
Topic: ${topic}
Difficulty: ${difficulty}
Question: ${question}
Candidate's answer: ${answer}

Score the answer from 0 to 100 based on technical correctness,
completeness, clarity, and relevance.

Return only JSON with this structure:
{
  "score": 0,
  "feedback": "Overall feedback",
  "strengths": ["strength 1"],
  "improvements": ["improvement 1"],
  "modelAnswer": "A strong example answer"
}
`

  const result = await generateJSON<InterviewEvaluation>(prompt)

  if (
    typeof result.score !== 'number' ||
    !Number.isFinite(result.score) ||
    result.score < 0 ||
    result.score > 100 ||
    typeof result.feedback !== 'string' ||
    !Array.isArray(result.strengths) ||
    !result.strengths.every((item) => typeof item === 'string') ||
    !Array.isArray(result.improvements) ||
    !result.improvements.every((item) => typeof item === 'string') ||
    typeof result.modelAnswer !== 'string'
  ) {
    throw new Error('GEP returned an invalid interview evaluation.')
  }

  return result
}

