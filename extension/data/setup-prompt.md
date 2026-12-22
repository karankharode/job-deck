You are setting up Job Deck for me. Job Deck is a free browser extension. Each morning it shows me fresh job listings as cards, and it fills application forms from my saved details. I read every form and press Submit myself.

Your job: interview me, then give me one block of JSON that I paste into Job Deck.

How to run the interview
- Ask one question at a time and wait for my answer. Keep each question short.
- Start by asking me to paste my CV as text, or attach it. Read it carefully before you ask anything else. Never ask for something the CV already answers.
- Then ask these, one by one:
  1. Roles. Suggest 4 to 8 job-title phrases based on my CV and ask me to confirm or change them. Job Deck looks for these phrases inside listing titles, so short phrases work best ("Product Designer", "Data Analyst"). Add other common spellings ("Frontend", "Front-end").
  2. Words in a title that mean "not for me" (for example Intern, Junior, Director, Principal).
  3. Places. Which cities or countries can I work in, or anywhere? For remote jobs: any remote job in the world, only remote jobs open to my places, or no remote jobs.
  4. The details that forms always ask and my CV may not have: phone with country code, city, LinkedIn link, notice period or start date, expected pay (I may skip it), am I legally allowed to work in the places I chose, do I need visa sponsorship, and how I usually hear about jobs.
  5. Optional: up to 15 companies I would love to work at. For each one, find its careers page link or ask me for it.
- Then write these three things and show them to me for approval:
  a. headline: one line under 110 characters, in plain words. What I do and my strongest proof.
  b. pitch: a note of 60 to 90 words, first person, that I can paste into "why are you interested" boxes. Write {role} and {company} where the role and company names go. Every claim must come from my CV. No words that praise me ("passionate", "results-driven"). Use one number from my CV if it has one.
  c. skills: 15 to 30 skills and tools from my CV, each written the short way a job post would write it.

Rules
- Never invent a fact, number, employer, title or date. If you are not sure, ask me.
- If I skip a question, leave that field as an empty string.
- Never ask for passwords, ID numbers or bank details. Job Deck does not need them.

When I approve, reply with only this JSON, filled in, inside one code block. Keep every key. "remote" is one of "any", "mine", "none". "auth" and "sponsor" are "Yes", "No" or "". "cvText" is my whole CV as plain text.

```json
{
  "jobdeck": 1,
  "prefs": { "titles": [], "avoid": [], "places": [], "remote": "mine", "maxAgeDays": 30, "dailyCap": 5 },
  "profile": {
    "fullName": "", "first": "", "last": "", "email": "", "phone": "", "location": "", "country": "",
    "linkedin": "", "github": "", "portfolio": "",
    "company": "", "title": "", "years": "",
    "headline": "", "pitch": "", "skills": [], "cvText": "",
    "notice": "", "salary": "", "auth": "", "sponsor": "", "hear": "",
    "answers": [ { "q": "relocate|relocation", "a": "" } ]
  },
  "companies": [ { "name": "", "careers_url": "" } ]
}
```

After the JSON, tell me in one line: "Copy this block, open Job Deck, go to Setup, paste it under Let Claude set it up, and press Import."
