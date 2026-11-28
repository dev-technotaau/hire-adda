/**
 * Drafts of the first-job interview questions (STAGE-FEATURES.md FP4),
 * written 27 Nov 2026 for the owner's review. Loaded as drafts on the super
 * admin's Career content page; none reaches a candidate until approved there.
 */
export interface InterviewQuestionDraft {
  /** The role family (keys below), or 'hr-round' for the HR round */
  family: string;
  question: string;
  /** Why interviewers ask it: one sentence */
  whyAsked: string;
  /** How to answer: 2–4 sentences, concrete, for a fresher */
  howToAnswer: string;
}

export const INTERVIEW_QUESTION_DRAFTS: InterviewQuestionDraft[] = [
  // hr-round: the HR round every candidate meets
  {
    family: 'hr-round',
    question: 'Why do you want to work with our company?',
    whyAsked:
      'They want to know you chose this company on purpose and did some homework, rather than applying everywhere.',
    howToAnswer:
      'Before the interview, read the company’s website, recent news and the job description, and pick two specific things that appeal to you, such as their products, the training they give freshers or the clients they serve. Link those to what you want to learn in your first job. Avoid lines that would fit any company, like “it is a reputed brand” or “good work culture”, and make sure you have the company’s basic facts right.',
  },
  {
    family: 'hr-round',
    question: 'What are your strengths?',
    whyAsked: 'They are checking whether you know yourself and can back a claim with evidence.',
    howToAnswer:
      'Pick two or three strengths that matter for this role, and back each one with a short, real example from college, a project, an internship or a part-time job. If you say you are organised, for instance, say what you organised, how big it was and how it turned out. One strength with proof is worth more than a list of words like hardworking, honest and dedicated.',
  },
  {
    family: 'hr-round',
    question: 'What is your biggest weakness?',
    whyAsked: 'They want to see honesty, and whether you work on your gaps instead of hiding them.',
    howToAnswer:
      'Name a real weakness that won’t stop you doing this job, and say what you are doing about it. For example, if you hesitate to speak up in large groups, say so and describe what you are doing to get better, such as volunteering to present in class. Avoid fake weaknesses like “I work too hard” or “I am a perfectionist”, which interviewers hear every day.',
  },
  {
    family: 'hr-round',
    question: 'What are your salary expectations?',
    whyAsked:
      'They want to know whether your expectation fits their budget for freshers and whether you know the market.',
    howToAnswer:
      'Before the interview, find out what freshers in this role earn in this city, from job posts that show pay, salary pages and seniors who joined similar companies, and settle on a range. Give that range, for example “₹3–3.5 LPA”, and make clear whether you mean CTC or in-hand pay. If the company has a fixed package for freshers, it is fine to say you are happy to go with it. Don’t quote a number you can’t explain, and don’t invent other offers to push it up.',
  },
  {
    family: 'hr-round',
    question: 'Are you willing to relocate to another city?',
    whyAsked:
      'Many companies place freshers wherever there is a need, and they want to know before making an offer.',
    howToAnswer:
      'Answer honestly, because saying yes now and refusing the posting later can cost you the offer. If you can move, say so, and mention anything that makes it easier, like having lived away from home in a hostel. If you have a real limit, such as a family responsibility, explain it briefly and say which cities or regions work for you. It is fair to ask whether they help with the move, such as travel costs or a few days’ stay.',
  },
  {
    family: 'hr-round',
    question: 'When can you join?',
    whyAsked:
      'They are planning a training batch or a start date and need a date they can rely on.',
    howToAnswer:
      'Give a realistic date with the reason behind it, such as when your final exams end or when results are due. If you are in an internship or a part-time job, say how much notice you need to give there, and mention if you need a few days to move cities or collect documents like your provisional certificate. Once you give a date, keep it, because changing it at the last minute is one of the quickest ways to lose an offer.',
  },
  {
    family: 'hr-round',
    question:
      'There is a gap in your education, or since you graduated. What were you doing in that time?',
    whyAsked: 'They want to understand the gap and check that you are ready to work now.',
    howToAnswer:
      'Give the real reason in a sentence or two, whether it was preparing for a competitive exam, a family or health matter, or a backlog you had to clear. Then say what you did in that time that helps you now, such as a course, a project, part-time work or helping in a family business. Don’t hide the gap or change dates on your resume, since background checks will show it; a short, honest answer usually settles it.',
  },
  {
    family: 'hr-round',
    question: 'Where do you see yourself in five years?',
    whyAsked:
      'They want to know whether your plans fit the growth this role offers and whether you are likely to stay.',
    howToAnswer:
      'Talk about the skills and responsibility you want to build in this field, for example handling your own clients or projects, or leading a small team. Connect it to the path the company offers, which you can learn from the job description or from people who work there. Avoid naming a different career, saying you want the interviewer’s job, or saying you have no plans.',
  },
  {
    family: 'hr-round',
    question: 'Why should we hire you?',
    whyAsked: 'They want a short, specific summary of what you bring to this role.',
    howToAnswer:
      'Match two or three of the job’s main requirements with proof from your own record, such as a project that used the same skill, an internship task or a certificate you earned. Add one line about your attitude, like being quick to learn, but tie it to an example. Keep it under a minute, and don’t compare yourself with other candidates, since you don’t know them.',
  },
  {
    family: 'hr-round',
    question: 'Do you have any questions for us?',
    whyAsked: 'Good questions show real interest and that you have thought about the job.',
    howToAnswer:
      'Prepare two or three questions about the work itself, such as what training freshers get, what a typical day looks like, or how performance is reviewed in the first year. Asking about the next steps in the process is also fine. Avoid saying you have no questions, and keep questions about leave and holidays for after the offer, unless they decide whether you can take the job.',
  },
  {
    family: 'hr-round',
    question:
      'This role has a service bond for the first two years. Are you comfortable signing it?',
    whyAsked:
      'Companies that spend on training freshers want to know you will stay long enough for it to pay off.',
    howToAnswer:
      'Ask for the details before you answer: how long the bond is, how much you would pay if you leave early, and whether any original certificates are kept. If you plan to stay that long anyway, say yes and explain why the role suits you. If something worries you, ask about it calmly now rather than agreeing and backing out later.',
  },
  {
    family: 'hr-round',
    question: 'Are you comfortable working in shifts, including night shifts or weekends?',
    whyAsked:
      'Many roles run on rotating shifts, and they need people who can keep to them for months, not weeks.',
    howToAnswer:
      'Think about travel, safety and your health, then answer honestly, since a yes you can’t keep ends badly for both sides. It is fine to ask how often shifts rotate, whether transport is provided at night, and which days are weekly offs. If you can do some shifts but not others, say exactly which.',
  },
  {
    family: 'hr-round',
    question: 'Tell me about a difficult situation you faced and how you handled it.',
    whyAsked:
      'They want to see how you think and act under pressure, using something that really happened.',
    howToAnswer:
      'Pick a real example from college, a project, an internship or part-time work, like a teammate dropping out just before a deadline. Tell it in a simple order: the situation, what you did, the result, and one thing you learned. Keep the focus on your own actions and don’t blame others. A small, true story told clearly works better than a dramatic one.',
  },
  {
    family: 'hr-round',
    question: 'Are you planning higher studies, such as an MBA or a master’s?',
    whyAsked:
      'They invest in training freshers and want to know whether you might leave within a year to study.',
    howToAnswer:
      'Be honest about your plans. If further study is a possibility later, say you want a few years of work experience first and explain how this job fits that plan. If you are preparing for an exam like CAT, GATE or a government exam right now, say so and explain how you will manage both; that is far better than the company finding out after you join.',
  },
  {
    family: 'hr-round',
    question: 'Do you have any other offers?',
    whyAsked: 'They want to know how likely you are to accept and how quickly they need to move.',
    howToAnswer:
      'Tell the truth: if you have an offer, you can mention it without naming the company, and if you don’t, say where you are in other processes or that this one is your focus. If this company is your first choice, say so and give the reason. Never invent an offer to push up your salary or speed things up, because recruiters often ask to see the letter.',
  },

  // recruitment: recruiters, talent acquisition
  {
    family: 'recruitment',
    question:
      'Walk me through the recruitment process, from a new job opening to the day the person joins.',
    whyAsked: 'It checks that you understand the whole hiring cycle, not just calling candidates.',
    howToAnswer:
      'Go step by step: understanding the requirement with the hiring manager, writing and posting the job description, sourcing, screening calls, scheduling interviews, collecting feedback, the offer and salary discussion, and follow-up until the person joins. Say which steps you have actually seen, for example in an internship or while helping your college placement cell. A clear sequence in plain words is better than a list of HR terms.',
  },
  {
    family: 'recruitment',
    question:
      'How would you source candidates for a Java developer role with two years of experience in Pune?',
    whyAsked:
      'Sourcing is the core of the job, and they want to see whether you can search in a practical, targeted way.',
    howToAnswer:
      'Name the channels: job portal resume databases, professional networking sites, employee referrals and the company’s own past applicants. Show a simple Boolean search, such as (Java OR "Core Java") AND ("Spring Boot" OR Spring) AND Pune, with an experience filter of 1–3 years. Then explain how you would shortlist: matching skills, current location, notice period and expected CTC. If you haven’t used a paid resume database yet, say so and explain how you would learn.',
  },
  {
    family: 'recruitment',
    question: 'What would you ask a candidate in the first screening call?',
    whyAsked:
      'They want to see if you can quickly judge fit and collect what the hiring manager needs.',
    howToAnswer:
      'Cover the basics in a friendly order: current role and key skills, total and relevant experience, current and expected CTC, notice period, current location and willingness to relocate, and the reason for a change. Add one or two questions about the actual skills in the job description, so you judge fit instead of just filling a form. Mention that you would update the tracker with clear notes right after the call.',
  },
  {
    family: 'recruitment',
    question: 'What is the difference between CTC, gross salary and in-hand salary?',
    whyAsked: 'Recruiters discuss pay every day, and mixing these up leads to offer drops.',
    howToAnswer:
      'CTC is the total yearly cost to the company, including the employer’s PF contribution, gratuity, insurance and any bonus. Gross salary is the pay before deductions, and in-hand (take-home) salary is what reaches the bank after employee PF, professional tax and income tax. Add a simple example: a ₹3 LPA CTC is ₹25,000 a month on paper, but the monthly in-hand amount will be lower after deductions.',
  },
  {
    family: 'recruitment',
    question:
      'A candidate accepted your offer but stopped answering calls a week before joining. What would you do?',
    whyAsked: 'Offer drops are common, and they want to see your follow-up and backup planning.',
    howToAnswer:
      'Try a few channels at different times, such as a call, a WhatsApp message and an email, and the person who referred them if there is one. When you reach them, ask openly what has changed, whether it is a counter-offer, the location or a family reason, and see if a genuine concern can be solved. Tell the hiring manager early and keep one or two backup candidates warm. Never pressure or threaten a candidate; it damages the company’s name.',
  },
  {
    family: 'recruitment',
    question: 'The hiring manager keeps rejecting every profile you send. What do you do?',
    whyAsked:
      'It checks whether you can work with a hiring manager and fix the brief instead of sending more profiles blindly.',
    howToAnswer:
      'Ask for specific feedback on the rejected profiles and recheck the requirement: the must-have skills, the salary budget, the notice period they can accept and the location. Send two or three sample profiles and agree on the right fit before sourcing in bulk. If you have handled a similar back-and-forth, in a placement cell or a group project for example, mention it briefly.',
  },

  // hr: HR executives, payroll, people operations
  {
    family: 'hr',
    question: 'What are the main functions of an HR department?',
    whyAsked:
      'They want to see that you understand what HR actually does day to day, beyond hiring.',
    howToAnswer:
      'Cover the main areas: hiring and onboarding, attendance and payroll, statutory compliance like PF and ESI, employee relations and grievances, performance reviews, training, and exits. Then pick one or two that you have seen up close, for example in an internship, and describe what the work looked like. A short list with one real example is better than reciting textbook definitions.',
  },
  {
    family: 'hr',
    question: 'What are PF and ESI, and who is covered by them?',
    whyAsked:
      'Every HR and payroll role handles them, so this is a basic check of your compliance knowledge.',
    howToAnswer:
      'PF (Employees’ Provident Fund) is a retirement saving where the employee and the employer each contribute 12% of basic wages, and it is compulsory for establishments with 20 or more employees. ESI (Employees’ State Insurance) gives medical and cash benefits to employees earning up to ₹21,000 a month gross, with a small contribution from both sides. Say what you know clearly, and add that you would check the latest limits, since they are revised from time to time.',
  },
  {
    family: 'hr',
    question: 'Walk me through how you would process the monthly payroll.',
    whyAsked:
      'Payroll errors upset employees quickly, so they want to see that you know the steps and the checks.',
    howToAnswer:
      'Describe the order: collect attendance, leave and loss-of-pay data; add new joiners, exits and pay changes; calculate gross pay, then deductions like PF, ESI, professional tax and TDS; get approval; release salaries and payslips; and deposit the statutory dues on time. Mention one check you would make, such as comparing the total with last month and explaining any big difference. If you used a payroll tool or Excel for this in an internship, say what you did.',
  },
  {
    family: 'hr',
    question:
      'An employee is upset because their salary was credited short this month. What do you do?',
    whyAsked: 'They want to see whether you stay calm, check the facts and follow through.',
    howToAnswer:
      'Listen first, then check their payslip, attendance and leave records to find the cause, such as loss of pay, a missed allowance or a tax deduction. If it is an error, tell them when the correction will be paid and follow up until it is; if the deduction is correct, explain it simply with the records. Don’t promise anything before checking, and don’t blame the payroll team in front of the employee.',
  },
  {
    family: 'hr',
    question:
      'A team member tells you her manager has been making sexual comments to her. What would you do?',
    whyAsked:
      'It checks whether you take a sensitive complaint seriously and know the POSH process.',
    howToAnswer:
      'Listen without judging, thank her for telling you, and note down what she says. Explain the process under the POSH Act, which requires an Internal Committee to handle sexual harassment complaints, and help her file a complaint if she chooses to. Don’t investigate it yourself informally, don’t promise secrecy you can’t keep, and make sure she is protected from any retaliation.',
  },
  {
    family: 'hr',
    question: 'How would you plan a new joiner’s first week?',
    whyAsked:
      'Good onboarding keeps new hires, and they want to see practical, organised thinking.',
    howToAnswer:
      'Split it into before day one and the first week. Before joining, send the offer letter and a documents checklist, and arrange the laptop, ID card, email access and PF details; in the first week, plan an induction on policies, introductions to the team, a buddy and a check-in at the end of the week. If you have organised something similar, like an orientation for juniors in college, mention what you did.',
  },

  // sales: field and inside sales, business development
  {
    family: 'sales',
    question: 'Sell me this pen.',
    whyAsked: 'It shows whether you find out what the buyer needs before you start pitching.',
    howToAnswer:
      'Don’t jump into features; first ask a question or two, such as when they last used a pen and what bothered them about it. Then connect one or two features to what they told you, like a pen that doesn’t leak for someone who carries it in a shirt pocket. Finish by asking for the sale, for example whether they would like one, or a box for the office.',
  },
  {
    family: 'sales',
    question: 'What are the stages of a sale, from a lead to a closed deal?',
    whyAsked:
      'It checks that you understand the sales process and the words the team uses every day.',
    howToAnswer:
      'Explain the steps simply: finding leads, qualifying them (do they have the need, the budget and the authority to buy), the pitch or demo, handling objections, closing, and following up for repeat business or referrals. A lead is someone who may be interested, a prospect is a lead you have qualified, and a customer has bought. Use a real example if you have one, such as getting sponsors for a college fest.',
  },
  {
    family: 'sales',
    question: 'A customer says your product is too expensive. What do you say?',
    whyAsked:
      'Price objections come up every day, and they want to see if you can handle one without cutting the price at once.',
    howToAnswer:
      'Ask what they are comparing it with and what matters most to them, so you understand the real concern. Then explain the value in their terms, such as lower running cost, warranty or after-sales service, and offer a smaller plan or an EMI option if one exists. Don’t offer a discount straight away, and don’t run down the competitor.',
  },
  {
    family: 'sales',
    question: 'What will you do if you don’t meet your monthly target?',
    whyAsked:
      'Every sales job has targets, and they want to see how you handle rejection and a bad month.',
    howToAnswer:
      'Say you would look at your numbers to see where deals drop, whether it is too few calls, meetings that don’t convert or slow follow-ups, and fix that first. Mention that you would ask your manager or the top performers for advice. If you have worked to a target before, such as selling event passes or in a part-time retail job, say honestly how it went. Avoid claiming you will never miss a target.',
  },
  {
    family: 'sales',
    question:
      'Field sales means travelling around the city all day, sometimes on your own two-wheeler. Are you comfortable with that?',
    whyAsked:
      'Many freshers leave field roles in the first month, so they want to know you understand the daily reality.',
    howToAnswer:
      'Answer honestly. If you have a two-wheeler and a valid licence, say so; if you don’t, say that too and ask about the travel allowance or how other new joiners manage. Saying yes now and quitting after two weeks hurts your record more than a clear answer today.',
  },
  {
    family: 'sales',
    question: 'How would you get a first meeting with a business that has never heard of us?',
    whyAsked:
      'Business development depends on prospecting, and they want to see a practical plan, not just confidence.',
    howToAnswer:
      'Explain that you would research the business first, find the right decision maker, and reach them through a referral, a short call or a walk-in visit with a clear reason to meet. Mention follow-ups, since many meetings come only after a few tries, and that you would track every lead in a sheet or CRM. If you have done anything similar, like getting local shops to sponsor a college event, use it as your example.',
  },

  // customersupport: BPO voice and chat support
  {
    family: 'customersupport',
    question:
      'A customer is angry because their refund hasn’t come for two weeks. How do you handle the call?',
    whyAsked:
      'It checks whether you can calm someone down and still solve the problem within the rules.',
    howToAnswer:
      'Let the customer finish without interrupting, then apologise for the delay and confirm their details. Check the refund status, explain clearly what has happened, and give a realistic next step and timeline; if it needs escalation, raise it and share the reference number. Don’t argue, avoid long holds, and never promise something you can’t deliver.',
  },
  {
    family: 'customersupport',
    question: 'What do AHT, FCR and CSAT mean?',
    whyAsked:
      'These are the numbers your work will be measured on, so they check that you know them.',
    howToAnswer:
      'AHT is average handle time, which includes talk time, hold time and after-call work. FCR is first call resolution, meaning the issue is solved in the first contact, and CSAT is the customer satisfaction score from feedback. You can add that they pull against each other: rushing a call lowers AHT but can hurt FCR and CSAT.',
  },
  {
    family: 'customersupport',
    question:
      'How would you explain a simple process, like resetting a password, to a customer who isn’t comfortable with technology?',
    whyAsked: 'They want to see clarity and patience, which matter more than speed on most calls.',
    howToAnswer:
      'Give one step at a time in simple words, wait for them to finish each step, and confirm what they see on the screen before moving on. Avoid technical words, and if something is unclear, explain it a different way instead of repeating the same line. End by checking that the problem is solved and asking if they need anything else.',
  },
  {
    family: 'customersupport',
    question:
      'What is the difference between a voice and a non-voice process? Which do you prefer?',
    whyAsked:
      'They want to place you in the right process and see that you know what each involves.',
    howToAnswer:
      'In a voice process you handle calls, so tone, listening and clear speech matter; in a non-voice process you handle chats or emails, often several at once, so typing speed and written English matter. Say which you prefer and why, using something real, like your typing speed or experience talking to customers in a part-time job. If you are genuinely open to either, say so.',
  },
  {
    family: 'customersupport',
    question:
      'A customer wants something against company policy, like a refund after the return window has closed. What do you do?',
    whyAsked: 'It checks whether you can say no politely while keeping the customer’s trust.',
    howToAnswer:
      'Acknowledge their frustration and explain the policy in simple words, without blaming them or the company. Then offer what you can, such as a repair or an exchange, or pass the case to a supervisor if there is a genuine reason for an exception. Don’t make exceptions you aren’t allowed to make, and don’t promise that a supervisor will approve one.',
  },
  {
    family: 'customersupport',
    question: 'How do you stay calm after several difficult calls in a row?',
    whyAsked:
      'Support work is stressful, and they want to see that you have practical ways to cope.',
    howToAnswer:
      'Mention simple habits that work for you, like a short pause between calls where allowed, and reminding yourself that the customer is upset with the problem, not with you. Give a real example of staying calm under pressure, from a part-time job, a college event or helping at a family shop. Avoid claiming you never feel stressed; say how you handle it.',
  },

  // accounts: accounts executives, finance, CA articleship-type roles
  {
    family: 'accounts',
    question:
      'What is the difference between debit and credit? Explain with the golden rules of accounting.',
    whyAsked: 'This is the base of all accounting work, so they check that your basics are clear.',
    howToAnswer:
      'State the three rules: for real accounts, debit what comes in and credit what goes out; for personal accounts, debit the receiver and credit the giver; for nominal accounts, debit expenses and losses and credit incomes and gains. Then give a quick example, such as rent paid in cash: Rent A/c Dr, To Cash A/c. If they give you a transaction, take a moment to identify the account types before answering.',
  },
  {
    family: 'accounts',
    question: 'What is GST input tax credit, and when can a business claim it?',
    whyAsked:
      'Almost every accounts role handles GST, and input credit is where many mistakes happen.',
    howToAnswer:
      'Input tax credit is the GST a business pays on its purchases, which it can set off against the GST it collects on its sales. For example, if you paid ₹18 GST on purchases and collected ₹27 on sales, you pay only ₹9 to the government. To claim it, you need a valid tax invoice, the goods or services must be received and used for business, and the invoice should appear in your GSTR-2B, which shows the supplier has filed their return.',
  },
  {
    family: 'accounts',
    question: 'What is TDS? Give an example.',
    whyAsked:
      'TDS comes up in vendor payments and salaries, so they check that you understand who deducts it and why.',
    howToAnswer:
      'TDS (tax deducted at source) means the payer deducts tax before making certain payments, such as salary, rent, contractor payments and professional fees, and deposits it with the government. The deductor files TDS returns and issues a certificate, and the person paid sees the credit in their annual tax statement and can claim it. Talk about the cases you saw in your internship or articleship, and if you are unsure of a rate, say you would check the current one instead of guessing.',
  },
  {
    family: 'accounts',
    question: 'What is a bank reconciliation statement, and why do differences arise?',
    whyAsked:
      'It is a routine monthly task, and they want to know you can explain and clear the differences.',
    howToAnswer:
      'A bank reconciliation statement matches the balance in your cash book with the bank statement and explains the gaps between them. Common reasons are cheques issued but not yet presented, cheques deposited but not yet cleared, bank charges or interest not yet entered in the books, and direct credits or debits. If you prepared one during an internship or articleship, explain how you went about it.',
  },
  {
    family: 'accounts',
    question:
      'Which accounting software have you used, and how would you record a purchase bill in it?',
    whyAsked: 'They need someone who can start entering transactions with little hand-holding.',
    howToAnswer:
      'Name only the software you have really used, such as Tally or Zoho Books, and your level: creating ledgers, passing vouchers, GST settings or reports. Then walk through a purchase entry: choose the purchase voucher, select the supplier’s ledger, add the items or purchase ledger with quantity and rate, apply GST, and check the totals against the bill. If you only learnt it in a course, say so; many companies give a short practical test anyway.',
  },
  {
    family: 'accounts',
    question: 'The trial balance doesn’t match at month end. How would you find the error?',
    whyAsked: 'It shows whether you can look for errors in a calm, step-by-step way.',
    howToAnswer:
      'Start with the simple checks: totals, balances carried forward, and ledger balances taken to the wrong side. Then study the difference: if an entry equals half of it, that entry may be on the wrong side, and if it divides evenly by 9, two digits may have been swapped, like ₹540 entered as ₹450. Look for missing or one-sided entries, and correct them with proper journal entries, never by adjusting a figure to force a match.',
  },

  // banking: branch roles, relationship managers, loan officers
  {
    family: 'banking',
    question: 'What is KYC, and which documents can a customer use for it?',
    whyAsked:
      'KYC is part of almost every branch task, and getting it wrong is a serious compliance failure.',
    howToAnswer:
      'KYC (Know Your Customer) is how a bank verifies a customer’s identity and address before opening an account or giving a loan, to prevent fraud and money laundering. Name the common documents, such as Aadhaar, passport, voter ID and driving licence, along with PAN, and mention that KYC is updated periodically and can also be done over video. Make it clear you would never skip a check to open an account faster.',
  },
  {
    family: 'banking',
    question: 'What is CASA, and why do banks want to grow it?',
    whyAsked:
      'Branch staff and relationship managers usually have CASA targets, so they check you understand why it matters.',
    howToAnswer:
      'CASA means current account and savings account deposits. They are low-cost funds for the bank, because they pay little or no interest compared with fixed deposits, so a higher CASA ratio helps the bank lend profitably. You can add how you would grow it in practice, such as offering salary accounts to local businesses or current accounts to shopkeepers.',
  },
  {
    family: 'banking',
    question:
      'What is the repo rate, and how does a change in it affect a customer’s home loan EMI?',
    whyAsked:
      'Customers ask about rate changes, and they want to see that you can explain them simply.',
    howToAnswer:
      'The repo rate is the rate at which the RBI lends short-term money to banks. Most floating-rate home loans are now linked to an external benchmark such as the repo rate, so when it rises, the loan rate rises and the EMI or the loan tenure goes up, and the reverse happens when it falls. Don’t quote the current rate unless you checked it recently; explaining the idea clearly matters more.',
  },
  {
    family: 'banking',
    question:
      'A customer is upset because money was debited for a UPI payment that failed. How do you help?',
    whyAsked:
      'Failed transactions are a daily complaint, and they want to see patience and knowledge of the process.',
    howToAnswer:
      'Listen, apologise for the trouble, and note the details: date, amount and transaction reference number. Explain that failed UPI debits are normally reversed automatically within the timeline the RBI has set, and if that hasn’t happened, raise a complaint and give them the complaint number. Tell them when to expect an update, and never ask for their UPI PIN or OTP.',
  },
  {
    family: 'banking',
    question:
      'You have a target for selling insurance, but a customer clearly doesn’t need it. What do you do?',
    whyAsked:
      'Mis-selling is a serious problem in banking, and they are checking your judgement and honesty.',
    howToAnswer:
      'Say you would not push a product the customer doesn’t need, because mis-selling leads to complaints, cancellations and lost trust. Instead, find out what they do need, perhaps a fixed or recurring deposit, and offer that. Explain that you would meet targets by talking to more customers and matching products to real needs.',
  },
  {
    family: 'banking',
    question:
      'What is the difference between a secured and an unsecured loan, and what would you check before recommending a personal loan?',
    whyAsked:
      'Loan roles need basic credit judgement, and they want to see that you know what to look at.',
    howToAnswer:
      'A secured loan is backed by something the bank can recover, like a house or gold, while an unsecured loan, such as a personal loan or a credit card, is not, so it carries more risk and a higher rate. Before recommending a personal loan, check the credit score and report, income proof like salary slips, ITR or bank statements, existing EMIs against income, and job stability. Mention any loan work you saw during an internship, and keep to what you actually did.',
  },

  // software: developers
  {
    family: 'software',
    question: 'What is the difference between an array and a linked list?',
    whyAsked:
      'It is a basic data structures check that shows whether you understand how data is stored, not just the syntax.',
    howToAnswer:
      'An array stores elements next to each other in memory, so reading by index is fast (O(1)), but inserting or deleting in the middle is slow (O(n)) because other elements have to shift. A linked list stores nodes connected by pointers, so inserting or deleting is quick once you are at the right node, but reaching an element means walking from the start (O(n)). Finish with when you would choose each, ideally using code you have written.',
  },
  {
    family: 'software',
    question: 'Explain a project you built. What exactly was your part in it?',
    whyAsked:
      'They want to see real understanding of your own work, and they will dig into the details to check it.',
    howToAnswer:
      'Cover the problem it solves, the tech stack, the part you built yourself, one difficult bug or design decision, and the result. Be ready to draw the design, explain why you chose each tool and open the code if asked. If it was a team project, say clearly what you did and what others did; claiming the whole project usually falls apart within two follow-up questions.',
  },
  {
    family: 'software',
    question: 'Write a SQL query to find the second highest salary from an employees table.',
    whyAsked:
      'It is a common quick check of SQL thinking, including how you handle duplicate values.',
    howToAnswer:
      'One simple answer is SELECT MAX(salary) FROM employees WHERE salary < (SELECT MAX(salary) FROM employees). You can also show another way, like DENSE_RANK(), or ORDER BY on distinct salaries with LIMIT and OFFSET, and explain how each handles two people sharing the top salary. Think aloud as you write, since interviewers care about your reasoning as much as the final query.',
  },
  {
    family: 'software',
    question: 'Explain the four pillars of object-oriented programming with an example.',
    whyAsked:
      'OOP comes up in most fresher interviews, and they want to see whether you can apply it, not just define it.',
    howToAnswer:
      'Explain each one briefly: encapsulation (keeping data and the methods that use it together and hiding the internals), abstraction (showing only what is needed), inheritance (one class reusing another) and polymorphism (one interface, many forms, like method overriding). Use one example throughout, ideally from your own project, such as a Payment class with UPI and Card subclasses that each implement pay() differently. Avoid long textbook definitions you can’t explain in your own words.',
  },
  {
    family: 'software',
    question: 'How do you debug a problem you have never seen before?',
    whyAsked:
      'Debugging is a large part of daily work, and they want to see a method, not guesswork.',
    howToAnswer:
      'Describe your steps: reproduce the problem, read the full error message and logs, narrow down where it happens with print statements or a debugger, check what changed recently, and search the documentation for the error. Then give a real bug from one of your projects: what it was, how you found the cause and how you fixed it. Mention that you would add a test or a check so it doesn’t come back.',
  },
  {
    family: 'software',
    question: 'What happens when you type a website address in the browser and press Enter?',
    whyAsked:
      'It checks how well you understand the web from end to end and how clearly you explain it.',
    howToAnswer:
      'Walk through the main steps: the browser finds the server’s IP address through DNS, opens a connection (with TLS for HTTPS), sends an HTTP request, the server processes it and sends a response, and the browser renders the HTML, CSS and JavaScript. Go only as deep as you really know, and link it to your own work, such as an API you built for a project. It is fine to say where your knowledge stops.',
  },

  // data: data and business analysts
  {
    family: 'data',
    question: 'What is the difference between VLOOKUP and INDEX-MATCH?',
    whyAsked: 'Excel lookups are daily work for analysts, so this is a quick practical check.',
    howToAnswer:
      'VLOOKUP searches the first column of a range and returns a value from a column to its right, so it can’t look left and can break when columns are inserted. INDEX-MATCH finds the row with MATCH and returns the value with INDEX, so it works in any direction and is sturdier; newer Excel versions also have XLOOKUP. Mention where you used them, like matching two lists in a college project.',
  },
  {
    family: 'data',
    question: 'What is a primary key, and how is it different from a foreign key?',
    whyAsked: 'It checks the basic database understanding you need before writing joins.',
    howToAnswer:
      'A primary key uniquely identifies each row in a table, so it can’t be empty or repeated, like customer_id in a customers table. A foreign key is a column in another table that refers to that primary key, like customer_id in an orders table, and it is how the two tables are joined. Sketch two small tables while you explain; it makes the answer clear.',
  },
  {
    family: 'data',
    question: 'How would you find the customers who placed no orders last month?',
    whyAsked: 'It tests whether you can turn a business question into a correct SQL query.',
    howToAnswer:
      'Explain the logic first: take all customers and keep those with no matching order in last month’s date range. Then write it, for example with a LEFT JOIN from customers to orders and a WHERE condition that keeps rows where the order id is NULL, or with NOT EXISTS. Point out the trap: the date filter must go in the join condition, not the WHERE clause, or the query will return no one.',
  },
  {
    family: 'data',
    question:
      'You get a messy dataset with missing values and duplicates. What do you do before the analysis?',
    whyAsked:
      'Most real data is messy, and they want to know you clean it carefully before drawing conclusions.',
    howToAnswer:
      'First understand what each column means, then remove exact duplicates and look for near-duplicates, like the same name spelt two ways. For missing values, find out why they are missing, then remove, fill or flag them depending on the case, and fix formats such as dates and text case. Note every change so others can follow it, and give an example from a dataset you cleaned in a project.',
  },
  {
    family: 'data',
    question: 'Tell me about an analysis you did and what it showed.',
    whyAsked:
      'They want to see whether you can go from data to a useful conclusion, not just use tools.',
    howToAnswer:
      'Use a simple order: the question, the data, how you analysed it (Excel, SQL, Python or Power BI), what you found, and what someone could do with it. A college project works well, such as analysing placement data or sales at a family shop, if you explain the insight clearly. Avoid listing tools without saying what you found, and never inflate the numbers.',
  },
  {
    family: 'data',
    question: 'Sales dropped 15% last month. How would you find out why?',
    whyAsked: 'It is a classic case question that shows how you break a problem into parts.',
    howToAnswer:
      'First check that the data itself is correct and complete. Then break the drop down by region, product, channel and customer type, and compare with the same month last year to rule out seasons and festivals. Look for causes such as a price change, stock running out, a competitor’s offer or a website problem, and say what data you would ask for at each step.',
  },

  // dataentry: data entry, back office
  {
    family: 'dataentry',
    question: 'What is your typing speed, and how do you keep your accuracy high?',
    whyAsked: 'Speed and accuracy are the job, and many companies test both on the spot.',
    howToAnswer:
      'Give your real speed in words per minute and your accuracy from a recent typing test, since they may test you right there. Then explain your habits: checking against the source, not rushing at the end of a batch, and using shortcuts to save time. If your speed is still improving, say so and mention how you practise.',
  },
  {
    family: 'dataentry',
    question: 'Which MS Excel functions and shortcuts do you use regularly?',
    whyAsked:
      'Back-office work runs on Excel, and they want to know how quickly you can work in it.',
    howToAnswer:
      'Be specific and name only what you can do in front of them: shortcuts like Ctrl+Z, Ctrl+F and Ctrl+Shift+Arrow, tools like sort, filter, find and replace and remove duplicates, and functions like SUM, COUNTIF, TRIM and VLOOKUP. Show how you would use one, like TRIM to clean extra spaces from names. If you don’t know a function they mention, say so and say you will learn it.',
  },
  {
    family: 'dataentry',
    question:
      'You notice a mistake in the source document, like a wrong phone number. What do you do?',
    whyAsked:
      'It checks whether you follow the process instead of guessing, since wrong data costs money later.',
    howToAnswer:
      'Don’t guess or correct it yourself unless the process allows it. Flag it to your supervisor or mark the record as the process says, then carry on with the rest of the batch. If you caught an error like this in a part-time job or college work, mention it.',
  },
  {
    family: 'dataentry',
    question: 'How do you check your work before you submit a batch?',
    whyAsked:
      'They want people who catch their own errors instead of relying on someone else to find them.',
    howToAnswer:
      'Describe simple checks: compare the record count with the source, spot-check a few entries against the original, use filters to find blank cells, and use conditional formatting to highlight duplicates. Mention data validation, which stops wrong formats, like a 9-digit mobile number, from being entered at all. If you have used these checks before, say where.',
  },
  {
    family: 'dataentry',
    question: 'Data entry can be repetitive. How will you stay focused through a full shift?',
    whyAsked:
      'They want to know you can keep the quality steady for hours, not just for the first hour.',
    howToAnswer:
      'Be honest that the work is repetitive, and describe what helps you: small hourly targets, short breaks where allowed and a good sitting posture. Give a real example of steady, careful work, like months of exam preparation or a part-time job with routine tasks. Skip lines like “I love repetitive work”; a practical answer is more convincing.',
  },
  {
    family: 'dataentry',
    question:
      'A friend asks you for a customer’s phone number from the database you work on. What do you do?',
    whyAsked:
      'You will handle people’s personal data, and they need to know they can trust you with it.',
    howToAnswer:
      'Say clearly that you would refuse, because customer data can be used only for work, and sharing it breaks company policy and the law on personal data. Mention habits that protect data: no photos of the screen, no copying to personal pen drives or phones, and locking your computer when you step away. If something looks like a data leak, report it to your supervisor.',
  },

  // design: graphic and UI design
  {
    family: 'design',
    question: 'Walk me through a project in your portfolio.',
    whyAsked:
      'Your portfolio is your main proof, and they want to understand the thinking behind it.',
    howToAnswer:
      'Pick your two or three strongest pieces and, for each, explain the brief, your process from research and sketches to the final version, and why you chose the layout, colours and fonts. Say whether it was a college assignment, a freelance job or a brief you set yourself. Never show someone else’s work or an edited template as your own; it is easy to spot and ends the interview.',
  },
  {
    family: 'design',
    question: 'What is the difference between RGB and CMYK, and when do you use each?',
    whyAsked:
      'It is a basic technical check of whether you can prepare files correctly for screen and print.',
    howToAnswer:
      'RGB is for screens, where colours are made with light, and CMYK is for print, where colours are made with ink. Add the related checks: use 300 dpi images for print, add bleed to printed files, and convert colours before sending files to the printer, since some bright RGB colours look dull in print. If you have prepared a file for printing, like a poster or a visiting card, mention it.',
  },
  {
    family: 'design',
    question: 'What is the difference between UI and UX design?',
    whyAsked:
      'For UI roles, they want to see that you think about how something works, not only how it looks.',
    howToAnswer:
      'UX is about the whole experience: how easily someone can get a task done, from the flow of screens to research with users. UI is the visual layer: layout, buttons, colours, fonts and spacing. Give an example from your own work, such as a screen you changed after seeing people struggle with it.',
  },
  {
    family: 'design',
    question:
      'A client says your design should look “more modern” but can’t say what they mean. What do you do?',
    whyAsked:
      'Vague feedback is common, and they want to see if you can turn it into clear changes without getting defensive.',
    howToAnswer:
      'Ask questions to make it concrete: show a few reference designs and ask what they like, what feels old in the current version, and who the audience is. Then offer two directions based on their answers instead of guessing again. Stay calm and treat feedback as part of the work, not as criticism of you.',
  },
  {
    family: 'design',
    question: 'Which design tools do you use, and how comfortable are you with each?',
    whyAsked: 'They want to know how quickly you can start producing work with their tools.',
    howToAnswer:
      'Name the tools you really use, such as Figma, Photoshop, Illustrator, CorelDRAW or Canva, and your level in each, for example “confident in Figma, basic in Illustrator”. Offer to take a short design test, which many studios give anyway. If they use a tool you haven’t worked in, say you can learn it and give an example of a tool you picked up quickly.',
  },
  {
    family: 'design',
    question: 'How do you make a design easy to read and use?',
    whyAsked: 'It checks whether you understand basic principles such as hierarchy and contrast.',
    howToAnswer:
      'Explain the basics you follow: a clear hierarchy so the most important thing stands out, enough contrast between text and background, aligned elements, enough white space, and a small set of fonts and colours. Show one piece from your portfolio and point out a change you made for readability. Mention text sizes that are readable on a phone, since that is where most people will see the work.',
  },

  // marketing: digital marketing, content, social media
  {
    family: 'marketing',
    question: 'What is SEO, and what is the difference between on-page and off-page SEO?',
    whyAsked:
      'SEO is a basic skill for digital marketing roles, and they want to check your understanding goes beyond the name.',
    howToAnswer:
      'SEO is improving a website so it appears higher in search results without paying for ads. On-page SEO is what you do on the site itself, such as titles, headings, useful content, internal links and page speed; off-page SEO is mostly about other sites linking to and mentioning yours. If you worked on a blog or website, share what you changed and what happened, with real numbers even if they are small.',
  },
  {
    family: 'marketing',
    question: 'Which numbers would you track for a social media campaign?',
    whyAsked:
      'They want to see whether you measure results against a goal instead of chasing likes.',
    howToAnswer:
      'Start from the goal: for awareness, track reach and impressions; for engagement, the engagement rate and shares; for leads or sales, clicks, click-through rate, conversions and cost per lead. Explain that followers and likes alone don’t show business results. Use an example from a page you have managed, such as a college club’s handle, with its actual numbers.',
  },
  {
    family: 'marketing',
    question:
      'How would you spend a ₹10,000 ad budget to get enquiries for a local coaching institute?',
    whyAsked:
      'It checks practical planning: targeting, choice of platform and measuring the cost per enquiry.',
    howToAnswer:
      'Start with the goal and the audience: students and parents within a few kilometres, in the right age group. Suggest a split, such as search ads for people already looking for coaching and social media ads with a clear offer like a free demo class, starting small and moving money to whatever brings enquiries at the lowest cost. Say how you would track enquiries, for example with a form or a phone number used only for the ads.',
  },
  {
    family: 'marketing',
    question: 'Write a social media post for our company right now.',
    whyAsked:
      'It is a quick test of your writing, your sense of the audience and how well you prepared.',
    howToAnswer:
      'Take a moment to ask who the post is for and what it should get people to do. Keep it short, with one clear message, a simple call to action and a tone that matches the brand. Reading the company’s social media pages before the interview makes this much easier, so make it part of your preparation.',
  },
  {
    family: 'marketing',
    question: 'A post you published is getting negative comments. What do you do?',
    whyAsked:
      'Brands are judged by how they respond, and they want to see calm, sensible judgement.',
    howToAnswer:
      'Read the comments to understand whether it is a genuine complaint, a misunderstanding or spam. Reply politely to genuine complaints and move the conversation to direct messages or a support channel, and tell your manager if it is serious or spreading. Don’t delete honest criticism or argue in public; remove only abusive or spam comments, as the brand’s policy allows.',
  },
  {
    family: 'marketing',
    question: 'Tell me about a campaign or piece of content you created and the result it got.',
    whyAsked: 'They want proof that you can create something and measure how it did.',
    howToAnswer:
      'Use a simple order: the goal, what you made, where you posted it and the result, with real numbers even if they are small, such as the registrations a college event got. If it didn’t work, say what you learned and what you would change. Never make up numbers; they may ask to see the page or its analytics.',
  },

  // operations: operations and admin executives
  {
    family: 'operations',
    question: 'What do you understand about the work of an operations executive?',
    whyAsked:
      'They want to know you have a realistic picture of the job before they hire you for it.',
    howToAnswer:
      'Explain that operations keeps the daily work running: tracking orders or tasks, coordinating with teams and vendors, keeping records and reports up to date, and solving problems as they come up. Link it to this company’s business, for example orders and returns for an online seller or bookings for a travel company. Mention anything you coordinated yourself, like the logistics of a college event.',
  },
  {
    family: 'operations',
    question: 'What is an MIS report, and how would you make one in Excel?',
    whyAsked:
      'Most operations and admin roles send regular reports, so they check that you can build one.',
    howToAnswer:
      'An MIS report is a regular summary, daily, weekly or monthly, of the key numbers a manager needs, like orders processed, pending cases or expenses. Explain the steps: collect and clean the data, summarise it with a pivot table or SUMIFS, add a simple chart, keep the same format every time and send it on time. If you have made a report like this, for attendance or a fest budget, mention it.',
  },
  {
    family: 'operations',
    question: 'A vendor keeps missing deadlines. What do you do?',
    whyAsked:
      'Managing vendors is a big part of operations, and they want to see firm but fair handling.',
    howToAnswer:
      'First find out why the deadlines are being missed, and check what the agreement says about delivery times. Agree on a clear plan to fix it with the vendor, put it in writing, and escalate to your manager if it continues. Keep a backup vendor in mind so the work doesn’t stop.',
  },
  {
    family: 'operations',
    question: 'Two managers give you urgent tasks at the same time. How do you prioritise?',
    whyAsked:
      'Operations work is full of competing requests, and they want to see that you communicate instead of silently dropping one.',
    howToAnswer:
      'Check the deadline and business impact of each task, such as which one affects customers or payments. Tell both managers which you are doing first and when the other will be done, and if you can’t decide, ask your reporting manager to set the order. Give a real example of juggling two commitments, like exams and a college event.',
  },
  {
    family: 'operations',
    question: 'How would you manage office supplies so that nothing runs out?',
    whyAsked: 'It checks basic admin discipline: records, reorder levels and cost control.',
    howToAnswer:
      'Keep a simple stock register or sheet, set a minimum level for each item, and reorder when stock reaches it. Check stock on a fixed day each month, compare vendor quotes, get approvals and keep the bill for every purchase. Mention any similar work you have done, like managing supplies for a hostel mess committee or a college club.',
  },
  {
    family: 'operations',
    question: 'Tell me about a time you improved the way something was done.',
    whyAsked: 'They want people who notice problems and fix them, not just follow routine.',
    howToAnswer:
      'Pick a real, small example from college, an internship or part-time work, like moving event registrations from paper to a shared sheet. Describe the situation, what you changed and the result, such as time saved or fewer mistakes. Keep it short and give credit to anyone who helped.',
  },

  // teaching: teachers, tutors
  {
    family: 'teaching',
    question: 'Why do you want to teach, and what has prepared you for it?',
    whyAsked: 'They want teachers who chose the job on purpose and will stay with their students.',
    howToAnswer:
      'Give a real reason backed by experience, such as tutoring children in your area, teaching in an NSS camp or your teaching practice during B.Ed. Mention your qualifications honestly, including whether you have cleared CTET or a state TET yet. Avoid answers like “I love children” on their own, or anything that suggests teaching is a backup plan.',
  },
  {
    family: 'teaching',
    question: 'Take a five-minute demo class on a topic of your choice.',
    whyAsked:
      'The demo shows how you actually teach, which matters more than anything you say about teaching.',
    howToAnswer:
      'Plan it in four parts: a question or example that grabs attention, a simple explanation with a real-life example, two quick questions to check understanding, and a short recap. Write clearly on the board, speak to the whole room and treat the interviewers as your students by asking them questions. Practise it at home with a timer so you finish on time.',
  },
  {
    family: 'teaching',
    question:
      'Some students in your class learn fast and some are struggling. How do you teach both?',
    whyAsked:
      'Every class is mixed, and they want to see that you won’t teach only to the top or the bottom.',
    howToAnswer:
      'Begin with a quick check of what students already know. Explain with examples, then give practice at two levels: guided questions for those who need support and extra challenges for those who finish early. Use peer learning, where a student who has understood explains to one who hasn’t, and give an example from your tutoring or teaching practice.',
  },
  {
    family: 'teaching',
    question: 'A student keeps disturbing the class. What do you do?',
    whyAsked: 'Classroom management is one of the hardest parts of the job for new teachers.',
    howToAnswer:
      'Stay calm, set clear rules early, and handle small disturbances without stopping the lesson, for example with a look or by moving closer. Talk to the student privately to understand the reason, and involve the coordinator or parents if it continues. Never insult a child or use physical punishment; it is banned, and schools take it very seriously.',
  },
  {
    family: 'teaching',
    question: 'How do you know whether students have understood the lesson?',
    whyAsked: 'They want to see that you check learning during the lesson, not only in exams.',
    howToAnswer:
      'Mention simple checks: asking questions to different students, not just volunteers, a quick quiz or a few questions at the end, and looking at classwork as you walk around. Asking students to explain a step in their own words shows real understanding. Then say what you do when many students get it wrong: teach that part again in a different way.',
  },
  {
    family: 'teaching',
    question:
      'A parent complains that their child’s marks are low and blames your teaching. How do you respond?',
    whyAsked:
      'Talking with parents is part of the job, and they want to see calm, factual handling.',
    howToAnswer:
      'Listen fully without getting defensive, then share specific facts: test results, classwork and what you have noticed in class. Agree on a plan with the parent, such as extra practice, a check on homework and a follow-up meeting in a few weeks. Keep the tone respectful and focused on the child, and inform the coordinator if needed.',
  },

  // healthcare: nurses, pharmacists, medical representatives
  {
    family: 'healthcare',
    question: 'What are the “rights” of medication administration?',
    whyAsked:
      'Medication errors can harm patients, so this is a basic safety check for nurses and pharmacists.',
    howToAnswer:
      'Name the five core rights: right patient, right drug, right dose, right route and right time, and add right documentation, which many hospitals include. Explain how you check them, such as using two patient identifiers and double-checking high-alert drugs with a colleague. Mention what you practised during your clinical posting or internship.',
  },
  {
    family: 'healthcare',
    question: 'A patient refuses to take their medicine. What do you do?',
    whyAsked: 'It checks that you respect the patient’s rights while keeping them safe.',
    howToAnswer:
      'Ask calmly why they are refusing, since it may be side effects, fear or confusion, and explain what the medicine is for in simple words. If they still refuse, respect it, inform the doctor and record it in the notes. Never force a patient or hide medicine in food without a doctor’s order.',
  },
  {
    family: 'healthcare',
    question: 'A patient on your ward suddenly collapses. What do you do?',
    whyAsked:
      'Emergencies happen without warning, and they want to know you will act quickly and follow the protocol.',
    howToAnswer:
      'Check responsiveness and breathing, call for help or the hospital’s emergency code, and start CPR if there is no normal breathing and you are trained. Follow the protocol until the team arrives, then hand over clearly and record what happened. Mention your BLS training if you have it; if you don’t, say you are willing to get it.',
  },
  {
    family: 'healthcare',
    question:
      'A customer at the pharmacy asks for an antibiotic without a prescription. What do you do?',
    whyAsked:
      'It checks that you know the law on prescription drugs and will follow it under pressure.',
    howToAnswer:
      'Politely refuse, and explain that antibiotics are prescription-only (Schedule H) medicines and that taking them without a doctor’s advice can cause harm and drug resistance. Suggest they see a doctor, and help with suitable over-the-counter options only if the complaint is minor and within your role. Don’t give in, even if the customer is a regular or gets angry.',
  },
  {
    family: 'healthcare',
    question: 'How do you prevent infections, and how should biomedical waste be segregated?',
    whyAsked:
      'Infection control is basic to every clinical role, and waste segregation is a legal requirement.',
    howToAnswer:
      'Talk about hand hygiene before and after patient contact, using PPE correctly and keeping to sterile technique during procedures. For biomedical waste, explain the colour coding: yellow for anatomical and soiled waste, red for contaminated recyclable plastics like tubing, white puncture-proof containers for sharps, and blue for glassware. Mention how waste was handled where you did your clinical posting.',
  },
  {
    family: 'healthcare',
    question:
      'As a medical representative, you get two minutes with a busy doctor. How would you present our product?',
    whyAsked:
      'Detailing is the core of a medical rep’s job, and they want to see preparation and focus.',
    howToAnswer:
      'Prepare by knowing the doctor’s specialty and the kind of patients they see. Give one clear message about the product, such as what it treats and its main benefit as shown in approved literature, answer their question, and ask whether they would consider it for suitable patients. Stick to facts from the company’s approved material, and never offer gifts or make claims that break the pharma marketing code.',
  },

  // logistics: warehouse, supply chain, delivery operations
  {
    family: 'logistics',
    question: 'What is the difference between FIFO and FEFO, and when would a warehouse use each?',
    whyAsked:
      'Stock rotation is basic warehouse knowledge, and mistakes lead to expired or wasted stock.',
    howToAnswer:
      'FIFO (first in, first out) sends out the oldest stock first, while FEFO (first expired, first out) sends out the stock that expires earliest, even if it arrived later. FEFO is used for products with expiry dates, like food, medicines and cosmetics, and FIFO for most other goods. Give an example from a store or warehouse you have seen, if you have one.',
  },
  {
    family: 'logistics',
    question: 'Explain the warehouse process from receiving goods to dispatch.',
    whyAsked:
      'They want to check that you understand the full flow and the documents at each step.',
    howToAnswer:
      'Go in order: receiving goods against the purchase order and invoice, checking quantity and damage, and making a GRN (goods receipt note); put-away to the right bin location; picking for orders; packing; and dispatch with the invoice and an e-way bill where needed. Mention that the system is updated at each step so stock stays accurate. If you saw this during an internship or a plant visit, use it as your example.',
  },
  {
    family: 'logistics',
    question: 'The physical stock count doesn’t match the system. What do you do?',
    whyAsked:
      'Stock differences are common, and they want to see a careful, honest way of finding the cause.',
    howToAnswer:
      'Recount first, then check for entries not yet made, such as goods received without a GRN or dispatches not yet posted. Look at wrong bin locations, damaged items and returns. Record the difference, report it to your supervisor, and correct the system only with approval, never by quietly adjusting the numbers.',
  },
  {
    family: 'logistics',
    question: 'Several deliveries are getting delayed because of heavy rain. What would you do?',
    whyAsked:
      'Delays happen every day, and they want to see that you keep customers informed and plan around problems.',
    howToAnswer:
      'Inform customers early with a realistic new time, before they have to call you. Prioritise urgent or perishable orders, re-route or reassign riders where possible, and update the system with the reason for each delay. Afterwards, note what could be done better next time, such as keeping a backup vehicle ready.',
  },
  {
    family: 'logistics',
    question: 'What is an e-way bill, and when is it needed?',
    whyAsked:
      'Goods can’t move legally without the right documents, so this is a basic compliance check.',
    howToAnswer:
      'An e-way bill is an electronic document generated on the GST portal for moving goods, generally when the consignment is worth more than ₹50,000. It carries details of the goods, the supplier, the recipient and the transporter, including the vehicle number, and its validity depends on the distance. Add that you would check the current rules, since some limits vary by state.',
  },
  {
    family: 'logistics',
    question: 'How do you make sure safety rules are followed in a warehouse?',
    whyAsked:
      'Warehouses have real injury risks, and supervisors are responsible for safety on the floor.',
    howToAnswer:
      'Mention the basics: safety shoes and reflective jackets, forklifts driven only by trained operators, clear aisles and fire exits, stacking limits and safe lifting. Explain that you would check these daily, correct problems on the spot and report near misses, not just accidents. Give an example from an internship or plant visit if you have one.',
  },

  // hospitality: hotels, restaurants, front office
  {
    family: 'hospitality',
    question: 'Walk me through the check-in process at a hotel front desk.',
    whyAsked:
      'Check-in is the guest’s first experience of the hotel, so they check you know the steps and the rules.',
    howToAnswer:
      'Greet the guest, confirm the booking and take a valid photo ID; for foreign guests, take passport and visa details, since the hotel must report them on Form C. Then take the payment or deposit, issue the key card, and explain breakfast timings, Wi-Fi access and the checkout time. Mention anything you handled at the front desk during your industrial training.',
  },
  {
    family: 'hospitality',
    question: 'A guest arrives but their room isn’t ready yet. What do you do?',
    whyAsked:
      'Waiting is a common cause of complaints, and they want to see how you keep a guest comfortable.',
    howToAnswer:
      'Apologise, give a realistic time and check with housekeeping to speed things up. Offer something to make the wait easier, such as a seat in the lobby, a welcome drink or a place to keep their luggage. If the delay is long, inform your manager, who may approve another room or an upgrade.',
  },
  {
    family: 'hospitality',
    question: 'A guest complains that the food is cold. How do you handle it?',
    whyAsked:
      'It checks how you handle a complaint in front of other guests without making it worse.',
    howToAnswer:
      'Listen, apologise and offer to replace the dish right away, without arguing or blaming the kitchen in front of the guest. Inform the kitchen and your supervisor, and check back with the guest after the new dish arrives. Many hotels train staff to listen, empathise, apologise, resolve and follow up; mention it if you learnt this in training.',
  },
  {
    family: 'hospitality',
    question: 'How would you upsell to a guest without being pushy?',
    whyAsked:
      'Upselling adds revenue, and they want to see that you can do it while keeping guests happy.',
    howToAnswer:
      'Base the suggestion on what the guest needs, like a room upgrade for a couple celebrating an anniversary or a dessert to go with a meal. Describe it briefly and honestly, and accept a no politely. Share an example from your industrial training or a part-time job if you have one.',
  },
  {
    family: 'hospitality',
    question: 'What did you learn during your industrial training?',
    whyAsked:
      'For hotel management freshers, training is the main experience, and they want to see what you actually did.',
    howToAnswer:
      'Name the hotel and the departments you worked in, like front office, F&B service, housekeeping or the kitchen. Describe one or two tasks you handled and one thing you learned, such as managing a busy breakfast service. Be clear about what you did yourself and what you only observed.',
  },
  {
    family: 'hospitality',
    question: 'Why is grooming important in hospitality, and what standards do you follow?',
    whyAsked:
      'Guests judge the hotel by its staff, so they check that you understand grooming standards and follow them.',
    howToAnswer:
      'Explain that grooming is part of the service, since staff are the first thing a guest notices. Mention the basics: a clean, pressed uniform, neat hair, trimmed nails, minimal jewellery, a name badge and good posture. Show it in the interview itself by dressing neatly and arriving on time.',
  },

  // facilities: facility and maintenance supervisors, security
  {
    family: 'facilities',
    question: 'What would you check on a daily round of the building?',
    whyAsked:
      'Daily checks prevent most problems, and they want to see that you know what to look for.',
    howToAnswer:
      'List the main areas: cleaning of washrooms and common areas, lifts, the DG set and its fuel level, water tanks and pumps, electrical panels, fire extinguishers and their refill dates, air conditioning and security posts. Say you would follow a checklist, log what you find and follow up until each issue is closed. If you have done a similar round in an internship or a hostel, mention it.',
  },
  {
    family: 'facilities',
    question: 'What is preventive maintenance, and why does it matter?',
    whyAsked:
      'It checks whether you plan maintenance in advance instead of only reacting to breakdowns.',
    howToAnswer:
      'Preventive maintenance means servicing equipment on a schedule, like cleaning AC filters or servicing the DG set, so that it doesn’t fail suddenly. Breakdown maintenance is fixing things after they fail, which usually costs more and disrupts work. Mention that you would keep a maintenance calendar and track every service the AMC vendor does.',
  },
  {
    family: 'facilities',
    question:
      'The power goes off during working hours and the DG set doesn’t start. What do you do?',
    whyAsked:
      'Power cuts are common, and they want to see quick, safe action and clear communication.',
    howToAnswer:
      'Inform your manager and the people affected straight away, and make sure the lifts are checked for anyone stuck inside. Check the basics only if you are trained, such as fuel, battery and the changeover panel, and call the technician or AMC vendor. Afterwards, record the incident and its cause, and add a check to the schedule so it doesn’t happen again.',
  },
  {
    family: 'facilities',
    question: 'A visitor insists on entering without an ID or an appointment. What do you do?',
    whyAsked:
      'Security depends on following entry rules every time, even when someone pushes back.',
    howToAnswer:
      'Stay polite but firm: explain the rule and call the person they want to meet to confirm the visit. Allow entry only with an ID and a visitor pass, as per the process, and call your supervisor if the visitor argues. Never use force or insult anyone, and record the incident in the register.',
  },
  {
    family: 'facilities',
    question: 'What should be done in a fire emergency, and which extinguisher is used for what?',
    whyAsked: 'Fire safety is a core responsibility in facilities and security roles.',
    howToAnswer:
      'Raise the alarm, help people leave by the nearest exit to the assembly point, and call the fire brigade on 101 or 112. Use an extinguisher only on a small fire and only if you are trained, with the PASS method: pull the pin, aim at the base, squeeze and sweep. Know the types: water for wood and paper, CO2 for electrical fires, foam for oil and fuel, and ABC dry powder for most types.',
  },
  {
    family: 'facilities',
    question:
      'How would you manage housekeeping or security staff who are older and more experienced than you?',
    whyAsked:
      'Fresh supervisors often lead experienced teams, and they want to see respect and fairness.',
    howToAnswer:
      'Show respect for their experience and learn from them, especially in the first few weeks. Be clear and fair about rules, duty rosters and leave, and deal with problems privately rather than in front of others. If you led a team in college, the NCC or a part-time job, give a short example.',
  },

  // trades: electricians, technicians, ITI trades
  {
    family: 'trades',
    question: 'What safety steps do you take before working on a live circuit or panel?',
    whyAsked: 'Electrical work can kill, so safety is the first thing they check.',
    howToAnswer:
      'Switch off and isolate the supply at the MCB or main switch, lock it and tag it so no one switches it back on, and test with a tester or multimeter that the line is really dead. Use insulated tools, rubber gloves and a rubber mat, and don’t work alone on high-voltage equipment. If anything is unclear, stop and ask your supervisor; interviewers see that as maturity, not weakness.',
  },
  {
    family: 'trades',
    question: 'What is the difference between an MCB and an RCCB?',
    whyAsked: 'It is a basic technical check that every electrician is expected to pass.',
    howToAnswer:
      'An MCB (miniature circuit breaker) trips on overload or short circuit and protects the wiring and equipment. An RCCB (residual current circuit breaker) trips when current leaks to earth, for example through a person touching a faulty wire, so it protects people from electric shock. You can add that the two are often used together, and that an MCCB is a larger breaker for higher currents.',
  },
  {
    family: 'trades',
    question: 'How do you check voltage, continuity and resistance with a multimeter?',
    whyAsked:
      'The multimeter is a daily tool, and they want to see you use it safely and correctly.',
    howToAnswer:
      'Select the right mode and range first, and put the probes in the right sockets. Measure voltage across two points with the circuit on, check continuity and resistance only with the power off, and remember that current is measured in series, never directly across the supply. If they ask you to show it, go slowly and explain each step as you do it.',
  },
  {
    family: 'trades',
    question:
      'What is the least count of a vernier caliper and of a micrometer, and how do you take a reading?',
    whyAsked:
      'Accurate measurement is basic for fitters, machinists and mechanics, and it is often tested hands-on.',
    howToAnswer:
      'A standard vernier caliper has a least count of 0.02 mm and a standard micrometer 0.01 mm. Explain the reading: the main scale reading plus the matching vernier or thimble division multiplied by the least count, after checking for zero error. Practise on real parts before the interview, since many companies hand you the instrument and a part to measure.',
  },
  {
    family: 'trades',
    question: 'A machine stops in the middle of production. How do you find the fault?',
    whyAsked:
      'Fault finding is the core skill for technicians, and they want a method, not guesswork.',
    howToAnswer:
      'Make it safe first by isolating the machine, then ask the operator what happened just before it stopped. Check error codes and indicator lights, then the power supply, fuses and loose connections, before moving to individual parts. After fixing it, test the machine and record the fault and the repair in the logbook.',
  },
  {
    family: 'trades',
    question: 'Tell me about the work you did during your ITI practicals or apprenticeship.',
    whyAsked:
      'Hands-on experience matters more than marks in trade roles, and they want specifics.',
    howToAnswer:
      'Describe two or three specific jobs, like wiring a distribution board, rewinding a motor or making a welded joint, and the tools you used. Mention a mistake you made and what you learned from it. Bring your NTC or NAC certificate, be ready for a practical test, and describe only work you did yourself.',
  },

  // engineering: graduate engineer trainees (mechanical, civil, electrical)
  {
    family: 'engineering',
    question: 'Explain your final-year project. What was your role in it?',
    whyAsked:
      'It is the closest thing to real engineering work you have done, and they will test how deep your understanding goes.',
    howToAnswer:
      'Cover the problem, your approach, the calculations or design choices, your part in the team and the result, in about two minutes. Know the numbers and the reasons behind them, because follow-up questions usually go into the details. If parts were done by teammates or bought ready-made, say so clearly; claiming them shows up as soon as they ask a detailed question.',
  },
  {
    family: 'engineering',
    question:
      'Mechanical: what is the difference between stress and strain, and what does a stress-strain curve show?',
    whyAsked: 'It checks your grip on the core ideas behind design and material selection.',
    howToAnswer:
      'Stress is the internal force per unit area, in N/mm² or MPa, and strain is the change in length divided by the original length, so it has no unit. The curve shows the elastic region where Hooke’s law applies, the yield point, the ultimate strength and the breaking point. Draw the curve as you explain, and mention where you used these ideas, such as in your project or lab work.',
  },
  {
    family: 'engineering',
    question: 'Civil: what does M20 concrete mean, and why is curing important?',
    whyAsked:
      'Concrete grades and curing come up on every site, so this is a basic check for civil engineers.',
    howToAnswer:
      'M stands for mix, and 20 is the characteristic compressive strength of 20 N/mm² at 28 days; a common nominal mix for M20 is 1:1.5:3 of cement, sand and aggregate. Curing keeps the concrete moist so the cement can hydrate and gain strength, and IS 456 asks for at least 7 days with ordinary Portland cement, longer in hot or dry weather or with blended cements. Mention anything you saw on a site visit or internship, like curing with wet gunny bags or ponding.',
  },
  {
    family: 'engineering',
    question: 'Electrical: why are transformers rated in kVA and not in kW?',
    whyAsked:
      'It is a classic check of whether you understand machines rather than just memorising formulas.',
    howToAnswer:
      'The losses in a transformer depend on voltage (core or iron loss) and current (copper loss), not on the power factor of the load. Since the manufacturer doesn’t know what power factor the load will have, the rating is given in kVA, which depends only on voltage and current. If you are not sure of an answer in the interview, reason it out aloud instead of guessing.',
  },
  {
    family: 'engineering',
    question:
      'On site, a supervisor with twenty years of experience disagrees with your instruction. What do you do?',
    whyAsked:
      'Graduate engineers work with experienced crews, and they want to see respect combined with sound judgement.',
    howToAnswer:
      'Listen to their reasons first, since they may know something practical that you don’t. Check the drawing, specification or standard together, and if it is still unresolved, take it to your senior engineer instead of forcing your view. Hold firm only where safety or quality is at stake, and say so calmly.',
  },
  {
    family: 'engineering',
    question: 'What are 5S and Kaizen, and have you seen them used?',
    whyAsked:
      'Many plants run on these practices, and they want to see whether you will fit in on the shop floor.',
    howToAnswer:
      '5S stands for sort, set in order, shine, standardise and sustain, a way of keeping the workplace organised and clean. Kaizen means small, continuous improvements, often suggested by the people doing the work. If you saw these during an internship or industrial visit, describe one example, like a tool board with a marked place for every tool.',
  },

  // legal: legal associates, paralegals
  {
    family: 'legal',
    question:
      'The IPC, CrPC and Indian Evidence Act have been replaced. What are the new laws called, and when did they come into force?',
    whyAsked: 'It checks whether you keep up with major changes in the laws you will work with.',
    howToAnswer:
      'The Bharatiya Nyaya Sanhita (BNS) replaced the IPC, the Bharatiya Nagarik Suraksha Sanhita (BNSS) replaced the CrPC, and the Bharatiya Sakshya Adhiniyam (BSA) replaced the Evidence Act, all from 1 July 2024. Add that offences committed before that date are still dealt with under the IPC, and proceedings pending on that date continue under the old procedure, so you need to know both for now. Say you check the section mapping each time instead of relying on memory.',
  },
  {
    family: 'legal',
    question: 'What are the essentials of a valid contract under the Indian Contract Act?',
    whyAsked: 'Contracts are central to most legal work, so this checks your basics.',
    howToAnswer:
      'Under section 10 of the Indian Contract Act, 1872, a valid contract needs an offer and acceptance, lawful consideration, parties competent to contract, free consent and a lawful object, and it must not be one the Act expressly declares void. Explain one element with an example, such as how consent obtained by coercion makes a contract voidable. Mention any contract you reviewed or drafted during an internship.',
  },
  {
    family: 'legal',
    question: 'How would you draft a legal notice? What should it contain?',
    whyAsked:
      'Junior associates draft notices often, and they want to see that you know the structure.',
    howToAnswer:
      'Explain the parts: the sender’s and recipient’s details, the facts in date order, the legal basis of the claim, the specific demand, the time given to comply, and what will follow if they don’t, signed by the advocate. Mention that it is usually sent by registered post or speed post, and that proof of sending and delivery is kept on file. If you drafted one during an internship, describe it briefly without sharing client details.',
  },
  {
    family: 'legal',
    question:
      'A senior asks you to research case law on a point by tomorrow morning. How do you go about it?',
    whyAsked: 'Research is the main work of a junior, and they want a method they can rely on.',
    howToAnswer:
      'First make sure you understand the exact question and the facts, and ask if anything is unclear. Start with the statute and a commentary, then search legal databases for judgments of the Supreme Court and the relevant High Court, and check that each one has not been overruled. Give a short note with the answer, the key cases with citations and the important paragraphs, and flag anything you are unsure about.',
  },
  {
    family: 'legal',
    question:
      'A client calls you directly and asks whether they will win the case. What do you say?',
    whyAsked: 'It checks your professional judgement and whether you know the limits of your role.',
    howToAnswer:
      'Don’t promise a result; no one can guarantee how a case will end, and the rules for advocates don’t allow it. Explain the next steps and likely timelines in general terms, and pass the question to the senior handling the matter. Keep everything the client tells you confidential, and note the call in the file.',
  },
  {
    family: 'legal',
    question: 'Tell me about your internships. What did you actually work on?',
    whyAsked:
      'Internships are a law graduate’s main experience, and they want specifics, not a list of names.',
    howToAnswer:
      'For each important internship, mention the court, firm or chamber and the work you did, such as drafting a reply, preparing a research note or attending hearings. Pick one piece of work and explain it in a little detail, along with what you learned. Be clear about what you did yourself and what you only observed.',
  },
];
