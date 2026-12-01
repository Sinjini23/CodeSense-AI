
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

export interface AIReviewFinding {
  category: 'bug' | 'quality' | 'security' | 'performance'
  severity: 'error' | 'warning' | 'info'
  message: string
  explanation: string
  suggestedFix: string
  originalCode: string | null
  suggestedCode: string | null
}

export async function reviewCodeWithAI(
  code: string,
  language: string,
): Promise<AIReviewFinding[]> {
  const startTime = Date.now()

  const prompt = `
You are an experienced software engineer performing a careful code review.

Analyze the submitted ${language} code for:
- Potential logic bugs and incorrect behavior
- Code quality, readability, and maintainability
- Potential security vulnerabilities
- Performance problems and inefficient operations

Return ONLY a valid JSON array. Do not include Markdown fences, introductory text, or explanations outside the JSON.

Every finding MUST contain exactly these seven fields:

1. category: "bug", "quality", "security", or "performance"
2. severity: "error", "warning", or "info"
3. message: a short, descriptive issue title
4. explanation: explain why the issue matters
5. suggestedFix: a practical fix explained in plain language
6. originalCode: the exact code snippet from the submitted source that needs to be replaced, or null if it cannot be identified confidently
7. suggestedCode: the corrected replacement snippet, or null if a safe replacement cannot be determined

REVIEW RULES:
- Report only meaningful issues supported by the submitted code.
- Do not invent missing context, variables, functions, APIs, or surrounding code.
- Do not execute the submitted code.
- Do not report speculative problems as definite bugs.
- Use "error" for serious bugs or security issues.
- Use "warning" for potential bugs or risky patterns.
- Use "info" for minor quality improvements.
- Keep messages concise and explanations useful to developers.
- Every finding must include a practical suggestedFix.
- Return only valid JSON with double quotes around keys and string values.
- Do not invent line numbers or claim that you tested the code.
- If no meaningful issues are found, return [].

CODE REPLACEMENT RULES:
- originalCode must be copied verbatim from the submitted source code.
- Preserve the original snippet's punctuation and internal whitespace.
- originalCode must identify the smallest complete expression or code block that should be replaced.
- suggestedCode must be a replacement for originalCode, not an unrelated snippet.
- suggestedCode must contain code only, without Markdown fences or explanatory prose.
- Return the complete replacement for the selected original snippet, including any required closing parentheses, braces, or semicolons.
- Do not return the entire file when only a smaller section needs changing.
- Do not invent surrounding code or a replacement that depends on unavailable context.
- Before returning a finding, verify that originalCode occurs exactly in the submitted source.
- If the exact original snippet cannot be identified confidently, return null for BOTH originalCode and suggestedCode.
- If a safe replacement cannot be determined, return null for suggestedCode.
- If originalCode or suggestedCode is null, the frontend must not automatically apply that finding.

EXAMPLE OUTPUT:
[
  {
    "category": "bug",
    "severity": "error",
    "message": "Assignment used instead of comparison",
    "explanation": "The assignment changes the variable instead of checking whether the value is null.",
    "suggestedFix": "Use strict equality to compare the value.",
    "originalCode": "if (user = null) {\\n    return \\"No user\\";\\n  }",
    "suggestedCode": "if (user === null) {\\n    return \\"No user\\";\\n  }"
  },
  {
    "category": "security",
    "severity": "warning",
    "message": "Potential hardcoded credential",
    "explanation": "Hardcoded credentials can be exposed when source code is shared or committed.",
    "suggestedFix": "Move the credential into a secure environment variable and avoid logging it.",
    "originalCode": null,
    "suggestedCode": null
  }
]

Review the following code:

\`\`\`${language}
${code}
\`\`\`
`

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
            'You are an experienced software engineer performing code reviews. Follow the user instructions exactly and return only the requested JSON.',
        },
        {
          role: 'user',
          content: prompt,
        },
      ],
      temperature: 0.2,
      max_tokens: 4000,
      stream: false,
    }),
  })

  console.log(`GEP response time: ${Date.now() - startTime}ms`)

  if (!response.ok) {
    const errorBody = await response.text()

    throw new Error(
      `GEP API request failed (${response.status}): ${errorBody.slice(0, 500)}`,
    )
  }

const responseBody = await response.text()

console.log('GEP HTTP status:', response.status)
console.log('GEP content type:', response.headers.get('content-type'))
console.log('GEP response preview:', responseBody.slice(0, 500))

let result: unknown

try {
  result = JSON.parse(responseBody)
} catch {
  throw new Error(
    `GEP returned non-JSON content (HTTP ${response.status}): ${responseBody.slice(0, 200)}`,
  )
}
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
    throw new Error('GEP returned an empty or invalid review response.')
  }

  const text = firstChoice.message.content

  if (!text.trim()) {
    throw new Error('GEP returned an empty review response.')
  }

  const jsonText = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()

  let parsed: unknown

  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error(
      'GEP returned invalid JSON. Try the review again or adjust the prompt.',
    )
  }

  if (!Array.isArray(parsed)) {
    throw new Error('GEP returned an invalid review format.')
  }

  const validCategories = ['bug', 'quality', 'security', 'performance']
  const validSeverities = ['error', 'warning', 'info']

  for (const finding of parsed) {
    if (
      typeof finding !== 'object' ||
      finding === null ||
      !('category' in finding) ||
      !validCategories.includes(String(finding.category)) ||
      !('severity' in finding) ||
      !validSeverities.includes(String(finding.severity)) ||
      !('message' in finding) ||
      typeof finding.message !== 'string' ||
      !('explanation' in finding) ||
      typeof finding.explanation !== 'string' ||
      !('suggestedFix' in finding) ||
      typeof finding.suggestedFix !== 'string' ||
      !('originalCode' in finding) ||
      !(
        typeof finding.originalCode === 'string' ||
        finding.originalCode === null
      ) ||
      !('suggestedCode' in finding) ||
      !(
        typeof finding.suggestedCode === 'string' ||
        finding.suggestedCode === null
      )
    ) {
      throw new Error(
        'GEP returned a finding that does not match the expected review schema.',
      )
    }
  }

  return parsed as AIReviewFinding[]
}
