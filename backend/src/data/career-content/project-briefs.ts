/**
 * Drafts of the fresher project briefs (STAGE-FEATURES.md FP2), written
 * 27 Nov 2026 for the owner's review. Loaded as drafts on the super admin's
 * Career content page; none reaches a candidate until approved there.
 */
export interface ProjectBriefDraft {
  /** The skill it proves, exactly as listed below */
  skill: string;
  /** A short name for the project */
  title: string;
  /** What to build or do and why it proves the skill: 2–3 sentences */
  brief: string;
  /** 3–5 concrete steps, each one sentence */
  steps: string[];
  /** Roughly how long it takes, e.g. "2 weekends", "10 days, an hour a day" */
  timeNeeded: string;
  /** The resume line once done, with [brackets] where their own numbers go */
  resumeLine: string;
}

export const PROJECT_BRIEF_DRAFTS: ProjectBriefDraft[] = [
  {
    skill: 'Communication',
    title: 'A plain guide to a confusing process',
    brief:
      'Pick a process people around you struggle with, such as a scholarship application, a college exam form or opening a bank account, and explain it so a first-timer gets it right. You write a short guide, explain it in person at help sessions and log the questions you answer. It proves you can make something complicated clear, in writing and out loud, to real people.',
    steps: [
      'Choose a process that juniors, neighbours or an NGO’s visitors keep asking about, and go through it once yourself so you know every step.',
      'Write a two-page guide with numbered steps, the documents needed and the usual mistakes, in English and one more language people around you read.',
      'Ask three people who have never done it to follow the guide while you watch without helping, and rewrite every step where they got stuck.',
      'Share the guide in college or community WhatsApp groups, and run two short help sessions where people bring their questions.',
      'Log each question asked and how many people you helped, without noting anyone’s personal details.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Wrote a step-by-step guide to [scholarship applications] in English and [Hindi], shared it with [400] students and answered [60] questions in [2] help sessions.',
  },
  {
    skill: 'Customer Service',
    title: 'Handle a small business’s customer queries',
    brief:
      'Take over customer queries for a family shop, a local clinic or an NGO help desk for three weeks, on WhatsApp, by phone or in person. Log every query, how long the answer took and whether it was solved, then cut the waiting with ready answers. It proves you can handle real customers patiently and measure the service you give.',
    steps: [
      'Agree with the owner which channels you will handle, for how many hours a day, and what you may promise customers.',
      'Log each query in a Google Sheet with the time it came in, the time you answered, the topic and whether it was solved, but never the customer’s name or number.',
      'After the first week, group the queries by topic and write ready answers for the ten most common ones.',
      'Set up WhatsApp Business quick replies and an away message with those answers and the business hours.',
      'Compare the last two weeks with the first on average reply time, queries solved at first contact and complaints.',
    ],
    timeNeeded: '3 weeks, an hour or two a day',
    resumeLine:
      'Handled [180] customer queries over [3] weeks for a family hardware shop on WhatsApp and phone, cutting the average reply time from [2 hours] to [20 minutes] with [15] ready answers.',
  },
  {
    skill: 'Sales',
    title: 'Sell for a self-help group or a small maker',
    brief:
      'Sell real products for a women’s self-help group, a home-based maker or a family business, at stalls, society events and on WhatsApp. Log every pitch and sale so you can show your conversion rate, not just a total. It proves you can find buyers, handle objections and close.',
    steps: [
      'Agree on the products, prices, any discount you may give, and how the money and unsold stock will be handed back.',
      'Learn each product well enough to answer the five questions buyers ask most, and write a 30-second pitch for each.',
      'Sell on at least three weekend days at a college stall, a housing-society event or a local market, and share the catalogue in WhatsApp groups that allow it.',
      'Log each conversation in a sheet: what you offered, the objection you heard and whether they bought.',
      'After each day, change one thing in your pitch or display based on the objections, and compare the next day’s conversion.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Sold [₹42,000] of handmade products for a women’s self-help group over [3] weekends at stalls and on WhatsApp, converting [18%] of the [230] people I pitched.',
  },
  {
    skill: 'Sourcing',
    title: 'A sourcing playbook for three real openings',
    brief:
      'Pick three real entry-level openings from job boards and build what a recruiter would use to fill them: search strings, channels and a first message, with each search tested for how well it works. It proves you can find suitable people fast, which is what sourcers are judged on. Record only counts, never names or contact details, so no one’s personal data is kept.',
    steps: [
      'Choose three open entry-level roles in different fields, such as sales, accounts and customer support, and list the must-have and nice-to-have skills for each.',
      'Write at least five Boolean and Google X-ray search strings per role, for example site:linkedin.com/in with the role, skills and city.',
      'Run each string, check the first 30 results against the must-haves, count the ones that fit, and refine the string until that share rises.',
      'List five more channels for each role, such as college placement cells, job groups on Telegram and WhatsApp, referrals and free job boards, with why each suits the role.',
      'Write a short first-contact message for each role, and put everything into a two-page playbook.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built a sourcing playbook for [3] entry-level roles with [15] Boolean and X-ray search strings across [5] channels; the best string returned [70%] suitable profiles in its top [30] results.',
  },
  {
    skill: 'Business Development',
    title: 'Bring in sponsors for a college event',
    brief:
      'Win local businesses as sponsors or partners for your college fest, a club event or an NGO drive. You build a target list, a one-page offer and a tracked pipeline, and close the deals. It proves you can open doors with businesses and turn conversations into signed agreements.',
    steps: [
      'Get written approval from the organisers on what you can offer sponsors, such as stalls, logo placement, social posts or a talk slot, and at what price.',
      'Build a target list of 40 local businesses that want to reach students, from Google Maps and nearby markets, with why each might say yes.',
      'Write a one-page sponsorship offer with three packages and the audience numbers from last year’s event.',
      'Track every business in a sheet through the stages contacted, meeting, proposal, and signed or lost, with the reason for each loss.',
      'Confirm each deal in writing, deliver what was promised at the event, and send each sponsor a short report afterwards.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Raised [₹60,000] in sponsorship for my college fest from [7] local businesses after pitching [45], using a tracked pipeline and a three-package offer.',
  },
  {
    skill: 'Cold Calling',
    title: 'Call local employers for your placement cell',
    brief:
      'Offer to call local businesses for your college placement cell and invite them to hire interns or freshers from your college. You work from a script, call only numbers businesses publish themselves, and log every call. It proves you can open a conversation with a stranger, handle a quick no and book a next step.',
    steps: [
      'Agree with the placement cell what you are offering, who will follow up, and how you should introduce yourself.',
      'List 100 local businesses that hire freshers, with the phone numbers they publish on Google Maps or their websites, never personal numbers.',
      'Write a 30-second opening, the three questions you will ask, and answers to the five objections you expect.',
      'Make 20 to 25 calls a day for five days, and log each one: reached or not, the person’s role, the objection and the outcome.',
      'Rewrite the script after every 30 calls based on where calls ended, and compare your meeting rate before and after.',
    ],
    timeNeeded: '1 week, 2 to 3 hours a day',
    resumeLine:
      'Made [110] cold calls to local businesses for my college placement cell, reaching [62] decision-makers and booking [15] meetings that led to [6] internship openings.',
  },
  {
    skill: 'Excel',
    title: 'A sales dashboard for a small business',
    brief:
      'Turn a small business’s bill book or sales register into an Excel workbook that shows what sells, when and at what margin. Use three to four months of real sales lines from a family shop, a home bakery or a tiffin service, with no customer names. It proves you can clean data and use lookups, pivot tables and charts to answer a business question.',
    steps: [
      'Enter or import three to four months of sales lines with date, item, quantity, price and cost, using the free Excel for the web if you don’t have Excel.',
      'Clean the data with TRIM, data validation and a product list sheet, and bring in each item’s cost with XLOOKUP.',
      'Build pivot tables for sales and margin by item, weekday and month, and check their totals with SUMIFS.',
      'Put the key charts on one dashboard sheet with slicers, and highlight items sold at a loss with conditional formatting.',
      'Write three findings for the owner on one page, with the figure behind each.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built an Excel sales dashboard for a home bakery from [4] months of orders ([1,100] rows) with pivot tables, XLOOKUP and slicers; found [3] items that bring [60%] of profit and [2] sold at a loss.',
  },
  {
    skill: 'Audit',
    title: 'An audit planning memo for a listed company',
    brief:
      'Use the public annual reports of a listed company to plan its audit the way a junior on an audit team would. You read the auditor’s report, run an analytical review and design tests for the riskiest areas, the core of audit planning. It uses only public documents, so no client’s private data is involved.',
    steps: [
      'Download the last two annual reports of a listed mid-sized company, for example in FMCG or cement, from its website or the BSE site.',
      'Read the independent auditor’s report and its CARO annexure, and note each key audit matter and how the auditor dealt with it.',
      'In Google Sheets, work out ten ratios for both years, such as debtor days, inventory days and gross margin, and mark any change above 20%.',
      'For the three riskiest areas, write the audit tests you would run, such as vouching, confirmations or a stock count, and the documents you would ask for.',
      'Put it together as a four-page audit planning memo with the source page for every figure.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Prepared an audit planning memo for a listed FMCG company from its public annual reports: an analytical review of [10] ratios over [2] years and audit tests for [3] high-risk areas.',
  },
  {
    skill: 'Time Management',
    title: 'A three-week time audit with a real goal',
    brief:
      'Set one real goal for the next three weeks, such as finishing a short free course or one part of your final-year project, on top of everything you already do. Track your time, plan each week in blocks and compare what you planned with what happened. The time log and the finished goal are the record you can show.',
    steps: [
      'Write down the goal and what done looks like, such as a course certificate or a working part of your project.',
      'For the first four days, log your time in 30-minute blocks in a sheet or a free time tracker, without changing anything.',
      'Every Sunday, plan the coming week in time blocks, with the goal’s work at your most alert hours and a fixed cut-off for your phone.',
      'Each evening, mark which blocks happened, and each Sunday compare planned hours with actual hours.',
      'At the end, write half a page on what helped and what didn’t, and keep it with the log and the finished work.',
    ],
    timeNeeded: '3 weeks, 15 minutes a day for the log',
    resumeLine:
      'Finished [a free SQL course] in [3] weeks alongside [final-year classes] by planning in weekly time blocks; logged [64] focused hours and kept [85%] of planned blocks.',
  },
  {
    skill: 'Accounting',
    title: 'Keep a month’s books for a small business',
    brief:
      'Record one month of a real small business’s transactions, such as a family shop’s, a tuition centre’s or a college club’s, by double entry in Google Sheets. Take them from the journal to a trial balance and simple final accounts. It proves you can apply accounting rules to messy real bills, not just textbook entries.',
    steps: [
      'Collect one month of bills, receipts, bank entries and cash records with the owner’s permission, or use a practice case from ICAI’s free study material.',
      'Set up a chart of accounts, and record every transaction as a journal entry with the bill number as its reference.',
      'Post the entries to ledger accounts with SUMIFS, and prepare a trial balance that tallies.',
      'Prepare a profit and loss account and a balance sheet for the month, with closing stock from a physical count.',
      'List every bill that was missing or wrongly recorded, and give the owner a one-page note of what you found.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Kept double-entry books for a family stationery shop for [1] month ([310] transactions) in Google Sheets, through the trial balance to a profit and loss account and balance sheet; found [₹6,200] of unrecorded expenses.',
  },
  {
    skill: 'Critical Thinking',
    title: 'Fact-check fifteen viral claims',
    brief:
      'Collect claims that spread in WhatsApp groups or headlines on a topic you know, such as jobs, prices or exams, and test each one against primary sources. Rate each as true, misleading or false, with the evidence. The published write-up shows how you weigh evidence and spot weak reasoning.',
    steps: [
      'Collect 15 claims with numbers in them from forwards, posts or headlines on one topic, keeping only the claim and not who sent it.',
      'For each claim, find the primary source, such as RBI, MoSPI or data.gov.in figures, the original report or the full speech.',
      'Rate each claim true, misleading or false, and write two or three lines on why, naming the exact table or page you used.',
      'Group the mistakes you found, such as a wrong base year, percentages confused with percentage points, or one case taken as a trend.',
      'Publish the write-up as a blog post, a LinkedIn article or in your college magazine, and note how many people read it.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Fact-checked [15] viral claims about [jobs and prices] against RBI, MoSPI and other primary sources and published the findings: [5] false and [6] misleading, read by [900] people.',
  },
  {
    skill: 'Field Sales',
    title: 'Get a local product onto kirana shelves',
    brief:
      'Help a home-based maker or a small local brand, such as a pickle, papad or snack maker, get its product stocked in nearby kirana stores. You plan beats, visit shops, take orders and follow up on payments and re-orders, the daily work of an FMCG sales rep. It proves you can sell face to face, plan a route and keep shops buying.',
    steps: [
      'Agree the trade price, shop margin, minimum order and credit terms with the maker, and check the product has FSSAI registration and a proper label.',
      'Map 60 kirana stores across three beats near you in a sheet, with shop size, footfall and whether they stock similar products.',
      'Visit each beat on fixed days with samples, pitch the margin and why their customers will buy it, and log each visit’s outcome.',
      'Go back to the shops that stocked it after a week to check sales, collect payment and take re-orders.',
      'Total the orders, repeat orders and collections per beat, and note which beat and pitch worked best.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Mapped [60] kirana stores across [3] beats and got a home-made pickle brand stocked in [11] of them, with [₹15,000] in orders and [7] repeat orders in [3] weeks.',
  },
  {
    skill: 'Python',
    title: 'Automate a chore done by hand',
    brief:
      'Find a repetitive task someone around you does by hand, such as making participation certificates for a college fest or merging attendance sheets, and replace it with a Python script. Real users and a before-and-after time make it convincing. It proves you can write working Python that saves people time.',
    steps: [
      'Find the task, get permission from whoever owns the data, and time how long it takes by hand now.',
      'Write a script that reads the sheet with pandas and makes the files with Pillow or ReportLab, with clear error messages for bad rows.',
      'Add command-line options, a requirements.txt file and tests for the tricky cases, such as long names or missing fields.',
      'Run it on the real job, check every output, and time the run.',
      'Put the code on GitHub with a README and made-up sample data, keeping the real list of names off GitHub.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Wrote a Python script that produced [450] participation certificates for my college fest from a Google Sheet in [4] minutes, replacing [2 days] of manual work.',
  },
  {
    skill: 'Lead Generation',
    title: 'Build and qualify a lead list for a local seller',
    brief:
      'Find and qualify business leads for a real local seller, such as a robotics-kit supplier for schools or a bakery that supplies cafés. You build the list from public business listings, score each lead and run outreach to find the ones ready to talk. It proves you can fill a sales pipeline with leads worth calling.',
    steps: [
      'Agree with the seller on their ideal customer, such as private schools with 500 or more students in your city, and what counts as a qualified lead.',
      'Build a list of 150 businesses from Google Maps, Justdial and their own websites, using only the business contact details they publish.',
      'Score each lead on three or four simple criteria, such as size, location and a visible need, and sort the list.',
      'Email the top 60 a short, specific message, and call the ones who don’t reply within three days.',
      'Hand over the leads who agreed to a demo or a quote, with notes, and report the response rate at each step.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built and scored a list of [150] schools in [Jaipur] from public listings for a local robotics-kit seller; outreach to the top [60] produced [22] qualified leads and [5] demos.',
  },
  {
    skill: 'Recruitment',
    title: 'Run your club’s recruitment drive',
    brief:
      'Run the yearly intake of new members for a college club or society, or of volunteers for a local NGO, from the role descriptions to the offers. You set fair criteria before reading any application, and collect only the data the drive needs. It proves you can run a recruitment process end to end and on time.',
    steps: [
      'Write a short description for each role with its duties, the time it needs and the three things you will select on.',
      'Collect applications through a Google Form that asks only what you will use, and post it in college groups and on notice boards.',
      'Score every application on a written rubric, with a second member scoring a sample to check you agree.',
      'Run short interviews with the same core questions for everyone, and record the scores right after each one.',
      'Send offers and polite regret messages, then delete the responses of those not selected once the drive closes.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Ran recruitment for my college’s entrepreneurship cell: wrote [4] role descriptions, screened [160] applications on a scoring rubric, interviewed [48] students and filled [12] places in [3] weeks.',
  },
  {
    skill: 'Valuation',
    title: 'Value a listed company from its public filings',
    brief:
      'Estimate what a listed Indian company is worth with a discounted cash flow model, and check it against similar companies. Everything comes from public annual reports and market prices. It proves you can build a valuation, defend its assumptions and explain the gap with the market price; it is an exercise, not investment advice.',
    steps: [
      'Pick a listed company with steady cash flows, and download five years of its annual reports from its website or BSE.',
      'Rebuild its income statement, balance sheet and cash flow in Google Sheets, and work out free cash flow for each year.',
      'Forecast five years with stated assumptions for growth, margins and capital spending, set a discount rate, and work out the value per share.',
      'Compare it with five listed peers on P/E and EV/EBITDA, using figures from their filings or a free site such as Screener.',
      'Write a two-page note with your value range, the three assumptions that move it most, and a sensitivity table.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Valued a listed Indian paints company from its public filings with a [5]-year DCF and [5] peer multiples, reaching [₹2,400–2,900] a share against a market price of [₹2,700], with a sensitivity table for [3] key assumptions.',
  },
  {
    skill: 'KYC',
    title: 'A KYC checklist built from RBI’s rules',
    brief:
      'Read RBI’s Master Direction on KYC and turn it into the checklist and risk-rating sheet a bank’s onboarding team would use. Test it on imaginary customer profiles that you write yourself. Never collect or use real people’s documents or identity numbers for this project.',
    steps: [
      'Download the current Master Direction on KYC from the RBI website, and note the documents accepted, the due diligence steps and the re-KYC periods.',
      'Build a checklist in Google Sheets for three customer types: an individual, a sole proprietor and a private limited company.',
      'Add a low, medium or high risk rating with the factors the direction names, and the re-KYC date each rating leads to.',
      'Write 15 imaginary customer profiles with planted gaps, such as an expired document or a mismatched address, and run them through your sheet.',
      'Write one page on what your checklist caught, what it missed, and which part of the direction each rule comes from.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built a KYC checklist and risk-rating sheet from RBI’s KYC Master Direction for [3] customer types and tested it on [15] made-up profiles, catching [11] of [13] planted gaps.',
  },
  {
    skill: 'Negotiation',
    title: 'Negotiate the bus and venue for a class event',
    brief:
      'Take on the bookings for a real class event, such as an industrial visit or the farewell, and negotiate price and terms with several vendors. Before every call, set a target price and a walk-away point, and log each offer. The log of quotes and concessions is the record of how you negotiate.',
    steps: [
      'Agree the budget, the must-haves and who makes the final decision with your class representative or faculty coordinator.',
      'Get at least three written quotes each for the bus and the venue, and write down your target price, walk-away price and best alternative for each.',
      'Negotiate the whole package, not just the price, such as paying in two parts, free extras or a cancellation clause, and log every offer and counter-offer.',
      'Confirm the final terms in writing, and check them on the day against what was agreed.',
      'Total the savings against the first quotes, and note which arguments moved each vendor.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Negotiated the bus and venue for my class farewell of [120] students across [6] vendor quotes and [3] rounds, cutting the total from [₹1.4 lakh] to [₹1.05 lakh] with every must-have kept.',
  },
  {
    skill: 'Problem Solving',
    title: 'Fix a queue or delay on your campus',
    brief:
      'Pick a small, real problem you can measure, such as the canteen queue at lunch, slow book returns at the library or late college buses. Measure it, find the root cause, try a fix with the people in charge and measure again. The before-and-after numbers and your notes are the proof.',
    steps: [
      'Measure the problem for five days, for example by timing 40 orders a day from joining the queue to food in hand.',
      'Map each step of the process and keep asking why until you reach a cause you can act on, with the evidence for each answer.',
      'Propose one low-cost fix to the person in charge, such as a pre-order slip or a separate counter for one item, and agree a one-week trial.',
      'Measure the same way during the trial, and compare both the averages and the worst cases.',
      'Write a one-page report with the numbers, and recommend keeping the fix only if it worked.',
    ],
    timeNeeded: '3 weeks, mostly at lunch hours',
    resumeLine:
      'Cut the lunch-hour wait at my college canteen from [18] to [7] minutes by tracing the cause through [200] timed orders and trialling a pre-order slip with the canteen owner.',
  },
  {
    skill: 'Interpersonal Skills',
    title: 'Mentor first-year students for a month',
    brief:
      'Volunteer as a peer mentor for a small group of first-year students, or of young people at an NGO, and meet them every week for a month. You listen, help with what they bring and ask for honest feedback at the end. Their anonymous feedback and your meeting log are the record you can show.',
    steps: [
      'Offer to mentor six to twelve juniors through your department, a club or an NGO, and agree how often you will meet.',
      'Hold a short one-to-one with each in the first week to learn what they want help with, and write down one goal for each.',
      'Meet weekly in a group or one to one, and keep a log of topics and actions, not personal details.',
      'Connect each mentee with at least one useful person, such as a senior, a teacher or an alumnus, where it helps their goal.',
      'At the end, collect anonymous feedback through a Google Form, and write down what you would change.',
    ],
    timeNeeded: '4 weeks, about 2 hours a week',
    resumeLine:
      'Mentored [10] first-year students for [4] weeks with weekly one-to-ones; [9] of [10] rated it useful in anonymous feedback, and [8] reached the goal they set.',
  },
  {
    skill: 'Git',
    title: 'Get pull requests merged into open source',
    brief:
      'Contribute small, real fixes to open-source projects on GitHub, such as documentation, tests or beginner bugs. Maintainers review your work in public, so the merged pull requests are proof anyone can check. It shows you can use branches, commits, rebases and code review the way teams do.',
    steps: [
      'Find two active projects you use, and pick issues labelled good first issue or documentation that no one has claimed.',
      'Fork the repository, create a branch for each issue, and make small commits with clear messages.',
      'Rebase on the latest main branch before you open the pull request, and fix any conflicts locally.',
      'Answer review comments with new commits, and squash them if the maintainers ask.',
      'Keep a short list of your pull requests with links, and note what each review taught you.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Got [3] pull requests merged into [2] open-source projects on GitHub, including [a documentation fix and a bug fix], working with branches, rebases and maintainer review.',
  },
  {
    skill: 'Java',
    title: 'A seat-booking system that never double-books',
    brief:
      'Build a seat-booking system in Java for a bus route or a college auditorium, with clean object-oriented design and tests. The hard part, two people booking the same seat at once, is what interviewers like to ask about. It proves you can write, test and explain Java beyond textbook programs.',
    steps: [
      'Design classes for routes or shows, seats, bookings and users, and draw them as a simple class diagram first.',
      'Build it as a Maven project in Java 17 or later, with booking, cancellation and a waiting list using the collections framework.',
      'Make booking safe when many users book at once, and prove it with a test that runs 100 threads against the same seats.',
      'Write JUnit 5 tests for the main rules, and measure coverage with JaCoCo.',
      'Put it on GitHub with a README that explains the design choices and how to run it.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built a seat-booking system in Java [17] for a [40]-seat bus route with a waiting list and thread-safe booking; [100] simultaneous users in a test caused no double bookings, with [85%] JUnit coverage.',
  },
  {
    skill: 'Data Privacy',
    title: 'A DPDP review of a registration form',
    brief:
      'Review the registration form of a college fest, a club or a small NGO against India’s Digital Personal Data Protection Act 2023. You map what personal data it collects and why, and write a clear notice and a deletion rule. Work only on the form’s questions and the process, never on the data people have already submitted.',
    steps: [
      'Read a plain summary of the DPDP Act 2023 and its rules, and note the duties on notice, consent, purpose, children’s data and deletion.',
      'List every field the form asks for, why it is needed, who sees it, where it is stored and for how long.',
      'Mark the fields that aren’t needed for the purpose, and check whether under-18s can register, since their data needs a parent’s consent.',
      'Write a short consent notice in plain English and one Indian language, with how to withdraw consent and whom to contact.',
      'Write a one-page data map and deletion rule, and give it to the organisers with your suggested changes.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Reviewed my college fest’s registration form against the DPDP Act 2023: mapped [14] personal-data fields, showed [5] weren’t needed, and wrote its consent notice and a [90]-day deletion rule.',
  },
  {
    skill: 'Data Analysis',
    title: 'Tomato and onion prices across mandis',
    brief:
      'Analyse three years of public mandi prices for tomatoes and onions to answer clear questions, such as when prices peak and how far they differ between markets in the same week. You clean a large real dataset, check what you see and write findings someone could act on. It proves the whole analysis cycle, not just charts.',
    steps: [
      'Download three years of daily tomato and onion prices for one or two states from Agmarknet or data.gov.in.',
      'Clean the data in Python with pandas or in Google Sheets, fixing market names, dropping duplicate rows and handling missing days.',
      'Work out monthly averages, the gap between the cheapest and dearest mandi each week, and the months with the sharpest jumps.',
      'Make five clear charts, each titled with its one-line takeaway.',
      'Write a two-page report with three findings, the limits of the data and how to reproduce it, and share it with your notebook or sheet.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Analysed [3] years of tomato and onion prices from [150] mandis ([2 lakh] rows of Agmarknet data) in Python; prices peaked in [July–August] and differed up to [3x] between mandis in the same week.',
  },
  {
    skill: 'JavaScript',
    title: 'An expense splitter for group trips',
    brief:
      'Build a web app in plain JavaScript that splits shared costs, such as a hostel trip or a flat’s monthly bills, and works out the simplest set of payments to settle up. No framework: just the DOM, events, local storage and clean functions you can test. Using it for a real trip gives you numbers to quote.',
    steps: [
      'Write the settle-up logic first as pure functions, and test it with edge cases such as unequal shares and someone who paid nothing.',
      'Build the interface with HTML, CSS and JavaScript modules to add people, add expenses and show who pays whom.',
      'Save trips in local storage, and let users export and import a trip as a JSON file.',
      'Host it free on GitHub Pages, and check it on a phone and in two browsers.',
      'Use it to settle a real group trip or a month of shared bills, and fix whatever confused the people using it.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built an expense-splitting web app in plain JavaScript that works out the simplest way to settle a group’s bills; used it to split [₹38,000] across [9] friends on a college trip.',
  },
  {
    skill: 'Payroll',
    title: 'A mock payroll for ten employees',
    brief:
      'Build a month’s payroll for a made-up company with ten imaginary employees, from salary structures to payslips and the dues the company must pay. Every employee and figure is invented, so no real salary data is involved. It proves you can apply PF, ESI, professional tax and TDS rules correctly.',
    steps: [
      'Create ten imaginary employees with different salaries, joining dates and states, including two whose pay falls within the ESI wage limit.',
      'Read the current PF, ESI and professional tax rules on the EPFO, ESIC and your state’s websites, and note each rate and limit with its source.',
      'Build a Google Sheet that works out gross pay, leave deductions, PF, ESI, professional tax, TDS on salary and the employer’s contributions.',
      'Make a payslip for each employee and a summary of what the company owes each authority and by when.',
      'Test the sheet with three tricky cases, such as a mid-month joiner, unpaid leave and an arrears payment, and fix what breaks.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built a mock monthly payroll for [10] imaginary employees in Google Sheets with PF, ESI, professional tax and TDS, producing payslips and a [₹1.9 lakh] summary of statutory dues; tested on [3] tricky cases.',
  },
  {
    skill: 'Agile',
    title: 'Run a team project in one-week sprints',
    brief:
      'Run your final-year project, a hackathon build or a club’s app as three one-week Scrum sprints with a real team. Keep a board, hold short stand-ups, demo at the end of each sprint and run a retrospective. The board history, sprint totals and retrospective notes show you can work the way agile teams do.',
    steps: [
      'Agree with your team to try Scrum for three one-week sprints, and pick a product owner and a scrum master.',
      'Write the work as user stories with acceptance criteria on a free board such as Jira or Trello, and estimate them in story points.',
      'Hold a 10-minute stand-up three times a week, and keep the board up to date.',
      'End each sprint with a demo to your guide or users, and a retrospective that picks one change to try in the next sprint.',
      'Track planned against finished points each sprint, and write a one-page summary of what changed.',
    ],
    timeNeeded: '3 weeks, alongside the project',
    resumeLine:
      'Ran my [4]-person final-year project in [3] one-week Scrum sprints on a free Jira board, finishing [38] of [42] planned story points, with a demo and a retrospective after each sprint.',
  },
  {
    skill: 'Retail Banking',
    title: 'Compare bank products and teach safe banking',
    brief:
      'Compare the everyday products of five banks from their public websites, then use what you learn to run a banking session for people who need it. Branch roles need both: knowing the products and explaining them simply. Use only published rates and rules, and never ask anyone for account details.',
    steps: [
      'Compare savings accounts, fixed deposits, recurring deposits and one basic loan at five banks, using their published rate cards and charges.',
      'Match the best options to five customer types, such as a student, a senior citizen, a shop owner, a salaried worker and a farmer.',
      'Read RBI’s public material on UPI and banking fraud, and on customer rights such as the Integrated Ombudsman Scheme.',
      'Run a 30-minute session for a housing society, an NGO or a self-help group on choosing an account, using UPI safely and where to complain.',
      'Collect anonymous feedback, and note the questions people asked so you can improve the session.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Compared [12] products across [5] banks from their public rate cards, and ran a session on savings and safe UPI use for [25] members of a local self-help group; [90%] found it useful.',
  },
  {
    skill: 'Reconciliation',
    title: 'Reconcile a bank account and a supplier ledger',
    brief:
      'Prepare a bank reconciliation and a supplier statement reconciliation for a sample trading firm, using practice data you build to look like the real thing. You match every line, explain each difference and post the corrections. It proves the matching, checking and accuracy finance teams need at every month-end.',
    steps: [
      'Build a sample cash book of 120 entries for a month, and a bank statement that differs through uncleared cheques, bank charges, interest and a UPI receipt not yet entered.',
      'Match the two in Excel or Google Sheets with XLOOKUP on amount, date and reference, and mark every line that doesn’t match.',
      'Prepare a bank reconciliation statement that explains each difference, and the journal entries that correct the books.',
      'Repeat it for a sample supplier, matching your purchase ledger against the supplier’s statement with a missing invoice and a short payment in it.',
      'Write a short checklist for doing this every month in under an hour.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Reconciled [120] bank and [60] supplier ledger entries for a sample trading firm in Excel, matching [92%] automatically with XLOOKUP and clearing [9] differences with correcting entries.',
  },
  {
    skill: 'Presentation Skills',
    title: 'Give one talk to three real audiences',
    brief:
      'Prepare one useful talk on a topic you know, such as managing money, a coding tool or exam strategy, and give it to three real audiences. Record it, collect feedback and improve it between talks. The recordings and feedback scores show how you present and how you improve.',
    steps: [
      'Choose a topic and the audiences, such as juniors, Class 11 students at a school or an NGO’s youth group, and agree a 15-minute slot with each.',
      'Build no more than ten slides with one point each, and rehearse twice with a timer.',
      'Give the talk, record it on a phone with the organiser’s permission, and collect feedback through a short form with a 1–5 score.',
      'Watch the recording, note three things to change, such as pace, filler words or an unclear slide, and fix them before the next talk.',
      'Give it twice more, and compare the scores and the questions asked.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Gave [3] talks on [personal finance basics] to [140] students at [2] colleges and a school, raising the average feedback score from [3.8] to [4.6] out of 5 across [90] responses.',
  },
  {
    skill: 'SAP',
    title: 'Map a business’s buying and selling to SAP',
    brief:
      'A working SAP system isn’t free to use, so the fair proof for a fresher is knowing the business processes SAP runs and the documents that record them. Map how a real small trader buys stock and sells to customers, step by step, to the SAP S/4HANA documents and transactions for each step. Back it with SAP’s free learning journeys so you can talk through the screens.',
    steps: [
      'Work through a free introductory SAP S/4HANA learning journey on learning.sap.com, noting the procure-to-pay and order-to-cash steps.',
      'Spend an hour with a small trader or distributor, such as a family business or a local wholesaler, noting how they buy stock, sell, bill and collect payment.',
      'Draw both processes in a free tool such as draw.io, one box per step, with who does it and the paper or message used today.',
      'Next to each step, write the SAP document and transaction that would record it, such as ME21N for a purchase order, MIGO for a goods receipt, MIRO for the supplier’s invoice, VA01 for a sales order, VL01N for a delivery and VF01 for billing.',
      'Add the master data each step needs, such as business partner and material records, and note where errors happen in today’s process.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Mapped the procure-to-pay and order-to-cash processes of a local electrical wholesaler, [16] steps in all, to SAP S/4HANA documents, transactions and master data, after SAP’s free S/4HANA learning journey.',
  },
  {
    skill: 'Risk Management',
    title: 'A credit scorecard on public loan data',
    brief:
      'Build a simple points-based credit scorecard on a public loan dataset, and check how well it separates borrowers who repay from those who default. Then work out the expected loss on a mock loan book. It proves you understand how lenders measure and limit credit risk, and it uses only anonymised public data.',
    steps: [
      'Download a public loan dataset with a default flag from Kaggle or the UCI repository, read its data dictionary, and set 30% of the rows aside for testing.',
      'Compare default rates across bands of five or six factors, such as income, loan size, existing debt and past defaults, in Google Sheets or Python.',
      'Give each band points by how much riskier it is, add them into one score, and split the loans into five score bands.',
      'Check the default rate in each band on the rows you set aside, and adjust the points if the rates don’t rise steadily from band to band.',
      'Work out the expected loss on a mock ₹1 crore loan book with an assumed loss given default, and write a one-page lending policy from your bands.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built a points-based credit scorecard on [1,000] loans from a public dataset; on held-back data the riskiest band defaulted [5x] as often as the safest, and expected loss on a mock [₹1 crore] book came to [₹3.2 lakh].',
  },
  {
    skill: 'Storytelling',
    title: 'Alumni career stories for your department',
    brief:
      'Interview five alumni or local people with an interesting path, and turn each conversation into a short story with a beginning, a turning point and a lesson. Publish them on your department’s page, a club’s Instagram or a blog, with each person’s consent. It proves you can find the story in real material and tell it so people read to the end.',
    steps: [
      'Get your department or club to agree to publish the series, and ask five people for a 30-minute recorded interview, with their consent to publish.',
      'Prepare questions that draw out moments and choices, such as the hardest week of their first job, not just a list of achievements.',
      'Write each story in 400 to 600 words with a clear opening scene, one turning point and a closing lesson, and send it to the person to check the facts.',
      'Publish two stories a week with photos they approve, and track the views, reads and comments for each.',
      'Compare the numbers with the page’s usual posts, and note which openings held readers best.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Wrote and published [5] alumni career stories for my department’s LinkedIn page from recorded interviews; they averaged [3,200] views against [800] for the page’s usual posts.',
  },
  {
    skill: 'AWS',
    title: 'A serverless feedback app on AWS',
    brief:
      'Build and deploy a small serverless app on AWS, such as a feedback form for a college event, on the free plan. You put together static hosting, a function, an API and a database, with tight permissions and alerts. It proves you can design, deploy and keep a cloud app safe and cheap.',
    steps: [
      'Create an AWS account on the free plan, and set a zero-spend budget alert before you build anything.',
      'Host the front end in S3 behind CloudFront, and write a Lambda function behind API Gateway that saves entries to DynamoDB.',
      'Give the function an IAM role with only the permissions it needs, and keep no access keys in your code.',
      'Add CloudWatch alarms for errors, and test with a load script before real users touch it.',
      'Write the setup as an AWS SAM template so it can be rebuilt in one command, and draw the architecture in your README.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built a serverless feedback app on AWS (S3, CloudFront, Lambda, API Gateway, DynamoDB) from one SAM template; it collected [1,200] responses at my college fest for [₹0] on the free plan.',
  },
  {
    skill: 'Stakeholder Management',
    title: 'Get one change agreed on your campus',
    brief:
      'Choose one change that needs several groups to agree, such as longer library hours in exam season, a water cooler on a floor or a new budget for a club. Map who has a say and what each cares about, then bring them to a decision. Your stakeholder map, meeting notes and the decision are the record.',
    steps: [
      'Write down the change you want and the evidence for it, such as library entry counts after 6 pm or a student survey.',
      'Map every group with a say, such as students, the librarian, the principal’s office, security and accounts, with what each gains or fears.',
      'Meet each group separately, starting with the ones who could block it, and adjust the proposal to their concerns.',
      'Send short written updates after every meeting so that everyone hears the same thing.',
      'Take the final proposal to the person who decides, and record the outcome and what you would do differently.',
    ],
    timeNeeded: '3 to 4 weeks, a few hours a week',
    resumeLine:
      'Got my college library’s exam-season hours extended by [3] hours a day by mapping [6] stakeholder groups, holding [5] meetings and presenting a survey of [420] students.',
  },
  {
    skill: 'Linux',
    title: 'Set up and secure your own Linux server',
    brief:
      'Run Ubuntu Server in a free virtual machine and set it up the way a junior admin would: users, SSH keys, a firewall, a web server, a service and automatic backups. Then practise the command line on OverTheWire’s free Bandit game. It proves you can work comfortably and safely on a Linux system.',
    steps: [
      'Install Ubuntu Server in VirtualBox, create a non-root user with sudo, and turn off password login in favour of SSH keys.',
      'Set up the ufw firewall, install nginx, and serve a simple page on only the ports you open.',
      'Write a Bash script that backs up a folder with the date in the file name, keeps the last seven copies and logs each run, and schedule it with cron.',
      'Run a small app as a systemd service that restarts on failure, and read its logs with journalctl.',
      'Clear the first 20 levels of OverTheWire Bandit, and keep notes on the commands each level taught you.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Set up and secured an Ubuntu server in a virtual machine with SSH keys, a ufw firewall, nginx, a systemd service and nightly backups from a [60]-line Bash script; cleared [20] levels of OverTheWire Bandit.',
  },
  {
    skill: 'C++',
    title: 'A fast search tool for a library of books',
    brief:
      'Write a command-line search engine in modern C++ that indexes a few hundred public-domain books and answers word queries in milliseconds. You use the STL, manage memory carefully and measure speed against a plain scan. It proves you can write efficient, tested C++ and explain the trade-offs.',
    steps: [
      'Download 200 to 300 public-domain books as plain text from a Project Gutenberg mirror, not by scraping the main site.',
      'Build an inverted index with std::unordered_map from each word to the books and positions where it appears, and save it to disk.',
      'Support single-word, multi-word and phrase queries, and rank results by how often the words appear.',
      'Time queries with std::chrono against a plain line-by-line scan, and profile the slowest part.',
      'Add GoogleTest unit tests and a CMake build, and explain your choice of data structures in the README.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built a command-line search engine in C++17 over [300] public-domain books ([180 MB]) with an inverted index, answering queries in [8 ms] against [1.2 s] for a plain scan.',
  },
  {
    skill: 'Power BI',
    title: 'A sales report on Indian e-commerce data',
    brief:
      'Build a multi-page Power BI report on a public Indian e-commerce sales dataset, with a proper data model and DAX measures. Show where sales come from, what gets cancelled and how both change by month. It proves you can turn raw data into a report a manager can use.',
    steps: [
      'Install the free Power BI Desktop on Windows, and download a public Indian e-commerce sales dataset from Kaggle with order dates, states, categories, amounts in rupees and order status.',
      'Clean it in Power Query, then build a star schema with a date table and separate tables for products and places.',
      'Write DAX measures for revenue, orders, average order value, cancellation rate and month-on-month growth.',
      'Build three pages, an overview, a state view and a product view, with slicers and drill-through.',
      'Share the .pbix file and screenshots on GitHub with a short write-up of the findings, since publishing to the web needs a paid licence.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built a [3]-page Power BI sales report on [1.2 lakh] orders from a public Indian e-commerce dataset with [10] DAX measures; it shows [Maharashtra] brings [18%] of revenue and cancellations cost [₹9 lakh].',
  },
  {
    skill: 'Project Management',
    title: 'Manage a real event from plan to close',
    brief:
      'Manage one real event from start to finish, such as a blood donation camp, a coding contest or a department seminar, with a written plan, budget and risk log. You run the team, track progress every week and close with a report against the plan. It proves you can deliver on time and on budget with people who don’t report to you.',
    steps: [
      'Write a one-page charter with the goal, date, budget in rupees, team and how success will be measured, and get the organisers to approve it.',
      'Break the work into tasks with owners and dates, and lay them out as a Gantt chart in Google Sheets or the free GanttProject.',
      'Keep a risk log of the top ten risks, such as a speaker dropping out or rain, each with a backup plan.',
      'Send a short weekly status update with what is done, what is late and the decisions needed, and track spending against the budget.',
      'After the event, write a closing report comparing the result, dates and costs with the plan, with lessons for next year.',
    ],
    timeNeeded: '3 to 4 weeks before the event, a few hours a week',
    resumeLine:
      'Managed a blood donation camp for my college’s NSS unit with a [4]-week plan, a team of [12] and a [₹25,000] budget; [140] donors gave blood and the camp came in [8%] under budget.',
  },
  {
    skill: 'Digital Marketing',
    title: 'No-budget marketing for a local business',
    brief:
      'Run four weeks of digital marketing for a local business, such as a clinic, a coaching centre or a café, without paying for ads. You set up its Google Business Profile, a WhatsApp Business catalogue and tracked links, and measure enquiries before and after. It proves you can plan, run and measure a campaign across channels.',
    steps: [
      'Agree a goal with the owner, such as more calls or walk-ins, and note the last four weeks’ numbers as the baseline.',
      'Set up or complete the Google Business Profile with photos, hours, services and posts, and ask happy customers for reviews without offering anything in return.',
      'Create a WhatsApp Business catalogue and a one-page site on Google Sites with Google Analytics, and tag every link you share with UTM parameters.',
      'Run a four-week calendar across the profile, WhatsApp status and one social channel, and track profile views, calls and visits each week.',
      'Earn a free Google Skillshop certification alongside, and write a one-page report comparing the results with the baseline.',
    ],
    timeNeeded: '4 weeks, a few hours a week',
    resumeLine:
      'Ran [4] weeks of no-budget digital marketing for a local physiotherapy clinic through its Google Business Profile, WhatsApp Business and UTM-tracked posts; profile views rose from [300] to [1,900] a month and calls from [8] to [31].',
  },
  {
    skill: 'Machine Learning',
    title: 'Predict used-car prices from public listings',
    brief:
      'Build a model that predicts used-car prices from a public dataset of Indian listings, such as the CarDekho data on Kaggle. Start with a simple baseline, improve on it honestly with validation, and serve it in a small app. It proves you know the whole machine learning workflow, from a baseline to a model someone can use.',
    steps: [
      'Download a public used-car dataset with price, year, kilometres, fuel, transmission and number of owners, and set a test set aside before you explore it.',
      'Set a baseline, such as the median price for each model and year, and record its average error in rupees.',
      'Train linear regression, random forest and gradient boosting models in scikit-learn, with cross-validation and features such as the car’s age.',
      'Report the test error once at the end, and show which features matter most with permutation importance.',
      'Serve the best model in a free Streamlit or Gradio app, and explain its limits in the README.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built a used-car price model on [8,000] public CarDekho listings with scikit-learn; gradient boosting cut the average error to [₹48,000] from a [₹1.6 lakh] baseline, served in a [Streamlit] app.',
  },
  {
    skill: 'Technical Support',
    title: 'Run a tech help desk for your hostel',
    brief:
      'Run a free help desk for your hostel, housing society or a local NGO for three weekends, fixing everyday laptop, phone, Wi-Fi and printer problems. Log every ticket, and write how-to articles for the common ones. The ticket log and articles show you can find causes, explain fixes and work like a support team.',
    steps: [
      'Announce fixed help-desk hours and a Google Form for tickets that asks for the device, the problem and how urgent it is.',
      'Log each ticket in a sheet with the time raised, the cause you found, the fix and the time closed.',
      'Never ask for or write down anyone’s passwords, and get the owner’s go-ahead before you install or delete anything.',
      'Write a short how-to article for each problem that came up three times or more, and share them in the group.',
      'At the end, total the tickets by type, the share fixed the same day and the average time to fix.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Ran a weekend tech help desk for my hostel for [3] weeks: logged and solved [64] laptop, Wi-Fi and phone issues, [90%] on the same day, and wrote [12] how-to articles for repeat problems.',
  },
  {
    skill: 'Docker',
    title: 'Containerise a three-part web app',
    brief:
      'Take a web app you have built, or a small open-source one, and run it with Docker as separate containers for the app, the database and a web server. Make the images small and the setup a single command. It proves you can package software so it runs the same on every machine.',
    steps: [
      'Write a Dockerfile for the app with a multi-stage build and a slim base image, and note the image size before and after.',
      'Write a Docker Compose file that runs the app, MySQL or PostgreSQL, and nginx, with a named volume for the data and health checks.',
      'Move every setting and secret into environment variables and a .env file that stays out of Git.',
      'Push the image to Docker Hub, and add a GitHub Actions workflow that builds it on every push.',
      'Write a README that takes a new developer from clone to running app in one command, and time it on a friend’s laptop.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Containerised a [3]-service web app (Node.js API, MySQL, nginx) with Docker Compose, cutting the API image from [1.1 GB] to [160 MB] and a new developer’s setup from [2 hours] to [5 minutes].',
  },
  {
    skill: 'Procurement',
    title: 'Run a real purchase from quote to delivery',
    brief:
      'Handle one real purchase for a college club, an event or a small business, such as fest T-shirts or a shop’s packaging, the way a purchase team would. You write the requirement, collect comparable quotes, choose on a scorecard, raise a purchase order and check the delivery. It proves you can buy well and keep a clear paper trail.',
    steps: [
      'Write a one-page requirement with quantity, specifications, delivery date and budget, and get it signed off by whoever pays.',
      'Send the same written request for quotation to at least four suppliers found on IndiaMART or in local markets, and ask for samples.',
      'Compare the quotes on a weighted scorecard in Google Sheets that covers price, sample quality, delivery time and payment terms.',
      'Raise a simple purchase order with the agreed terms, then check the delivery against it and record any shortfall or defect.',
      'Write a short summary of the total cost, the savings against the first quote and what you would do differently.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Ran the purchase of [300] fest T-shirts for my college: [5] supplier quotes on a weighted scorecard, a written purchase order and delivery checks; [₹54,000] in all, [16%] below the first quote, delivered [2] days early.',
  },
  {
    skill: 'Data Science',
    title: 'What makes a Bengaluru restaurant highly rated',
    brief:
      'Take a public dataset of Bengaluru restaurant listings, such as the Zomato data on Kaggle, and answer one question end to end: what goes with a rating above 4. You clean the data, test ideas statistically, build a simple model and explain the results to a non-technical reader. It proves you can go from a question to evidence, not just run a model.',
    steps: [
      'Write down your question and three hypotheses before you open the data, such as table booking or online ordering going with higher ratings.',
      'Clean the data in Python with pandas, handling missing ratings, duplicate restaurants and costs written as text.',
      'Explore it with charts, and test each hypothesis with a suitable statistical test, reporting effect sizes as well as p-values.',
      'Build a logistic regression that predicts a rating above 4, check it on held-back data, and explain which factors matter.',
      'Write a two-page report for a restaurant owner in plain words, and share the notebook on GitHub.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Analysed [51,000] public Zomato listings of Bengaluru restaurants in Python to find what goes with ratings above [4.0]; a [9]-feature logistic model reached [81%] accuracy on held-back data, with [table booking] the strongest factor.',
  },
  {
    skill: 'Azure',
    title: 'Host a class notes library on Azure',
    brief:
      'Build and host a small web app for your class, such as a library of notes and past question papers, on Azure with the free Azure for Students credit. You use App Service, Blob Storage and a database, with monitoring and a template that rebuilds it all. It proves you can deploy and run an app on Azure safely and within budget.',
    steps: [
      'Sign up for Azure for Students with your college email, which needs no card, and set a budget alert at a small amount.',
      'Deploy the web app to Azure App Service on the free tier, and store uploaded files in Blob Storage.',
      'Keep the data in Azure SQL Database on its free offer, with the connection string in the app’s settings and never in the code.',
      'Turn on Application Insights, and set an alert for failed requests.',
      'Write the whole setup as a Bicep template, delete the resources, and rebuild them from the template to prove it works.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built and hosted a notes library for my class of [60] on Azure (App Service, Blob Storage, Azure SQL) with Application Insights alerts and a Bicep template that rebuilds it in [6] minutes, all on the free student credit.',
  },
  {
    skill: 'Regulatory Compliance',
    title: 'A compliance calendar for a small company',
    brief:
      'Build the yearly compliance calendar for a sample private limited company: every return, filing and payment it owes under company law, GST, income tax, TDS and labour laws. Each entry cites its official source. It proves you can read rules carefully and turn them into deadlines a business can follow.',
    steps: [
      'Define the sample company: a private limited trading company in your state with a turnover of about ₹5 crore, ten employees and GST registration.',
      'From the MCA, GST, income-tax, EPFO and ESIC websites, list every filing and payment it must make, with the form, due date and late penalty.',
      'Record the exact rule or official page behind each entry, and mark anything you could not confirm.',
      'Lay it out as a month-by-month calendar in Google Sheets, with filters by law and by who in the company is responsible.',
      'Ask a commerce teacher or a practising CA to review ten random entries, and correct anything they flag.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built a compliance calendar of [34] statutory filings and payments for a sample private limited company from official MCA, GST, income-tax, EPFO and ESIC sources, each with its form, due date, penalty and rule.',
  },
  {
    skill: 'Inside Sales',
    title: 'Sell workshop seats by phone with a CRM',
    brief:
      'Run the sales for a real paid event, such as your club’s weekend coding workshop or a coaching centre’s crash course, by phone, email and WhatsApp from a free CRM. Work only with people who enquired or agreed to be contacted. It proves you can manage a pipeline remotely and close with steady follow-ups.',
    steps: [
      'Agree the price, any discount you may offer and the payment process with the organiser, and set up the free HubSpot CRM with your pipeline stages.',
      'Log every enquiry from the form, posts or posters in the CRM within an hour of it arriving.',
      'Call each enquiry to find out what they want from the workshop, and send a short follow-up with the details they asked for.',
      'Follow up on a set schedule, such as on day two, on day five and two days before the deadline, and log each outcome.',
      'At the close, report enquiries, conversations, seats sold and revenue, with the main reasons people didn’t buy.',
    ],
    timeNeeded: '2 to 3 weeks before the event, an hour a day',
    resumeLine:
      'Ran inside sales for a weekend coding workshop by phone and WhatsApp from a free HubSpot CRM: [140] enquiries, [38] seats sold and [₹19,000] in fees, with a [3]-step follow-up.',
  },
  {
    skill: 'Due Diligence',
    title: 'A red-flag report on a listed small company',
    brief:
      'Prepare the kind of due diligence report an investor or lender asks for before a deal, on a listed small company, using only public sources. You check its filings, ratings, legal cases, related parties and news, and back every finding with a source. It proves you can dig, verify and report risks without guessing.',
    steps: [
      'Pick a listed small company, and collect its last three annual reports and its stock exchange announcements from BSE or NSE.',
      'Check its company master data and registered charges on the MCA website, and read its credit rating rationales on the rating agencies’ sites.',
      'Search eCourts and SEBI orders for cases involving the company, and read the related-party transactions and auditor remarks in each annual report.',
      'List every red flag, such as a change of auditor, rising receivables or pledged promoter shares, with the evidence and its source page.',
      'Write a four-page report rating each risk high, medium or low, keeping to facts that are on public record.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Wrote a due diligence report on a listed small-cap company from [7] public sources (filings, MCA data, rating rationales, court and SEBI records), flagging [6] risks with evidence for each.',
  },
  {
    skill: 'Talent Acquisition',
    title: 'Coordinate one hiring drive and report its funnel',
    brief:
      'Coordinate one real hiring drive with your college placement cell or a small local employer, from the plan to the offers. Track every candidate through each stage and report the numbers a talent acquisition team watches, such as time to hire and offer acceptance. It proves you can plan hiring, keep a drive moving and measure it.',
    steps: [
      'Offer to coordinate the next campus drive at your placement cell, or one or two openings at a small local business, and agree what you are responsible for.',
      'Write the drive plan: roles, eligibility, channels, stages, dates and who interviews at each stage.',
      'Track every applicant’s stage in a shared sheet with only the fields the drive needs, and send updates so no one waits without news.',
      'Work out time to hire, conversion at each stage, offer acceptance and where the hires came from.',
      'Write a one-page report on what slowed the drive and two changes for next time, and delete the applicant sheet once the employer has its records.',
    ],
    timeNeeded: '2 to 3 weeks, around the drive',
    resumeLine:
      'Coordinated a campus drive for a logistics company with my college placement cell: [220] applicants through [4] stages to [18] offers in [12] days, with a funnel report showing [89%] offer acceptance.',
  },
  {
    skill: 'Salesforce',
    title: 'An admissions app in a free Salesforce org',
    brief:
      'Build an admissions-enquiry app for a coaching centre in a free Salesforce Developer Edition org, using made-up sample records. You design custom objects, automate follow-ups with Flow and report with dashboards. It proves you can configure Salesforce the way an admin does, backed by Trailhead badges.',
    steps: [
      'Sign up for a free Developer Edition org, and finish the Admin Beginner trail on Trailhead.',
      'Create custom objects for enquiries, courses and batches, with fields, picklists, a validation rule and page layouts.',
      'Build a record-triggered Flow that creates a follow-up task two days after an enquiry and updates its status when a seat is booked.',
      'Load 200 made-up enquiries with the Data Import Wizard, and build reports and a dashboard for enquiries by source and conversion by course.',
      'Set the sharing settings so a counsellor sees only their own enquiries, and record a short demo video.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built an admissions-enquiry app in a free Salesforce org with [3] custom objects, [4] Flows, validation rules and a dashboard on [200] sample records; earned [15] Trailhead badges.',
  },
  {
    skill: 'Tableau',
    title: 'A Tableau story on air quality in Indian cities',
    brief:
      'Publish an interactive Tableau Public story on air quality across Indian cities from public monitoring data, such as the CPCB-based dataset on Kaggle. Show the seasons, the worst cities and how pollution changed over the years. It proves you can design clear, honest charts and guide a reader through data.',
    steps: [
      'Install the free Tableau Public, and download a city-wise daily air quality dataset for India.',
      'Check the data for gaps and for stations that stopped reporting, and note what you left out and why.',
      'Build four or five views, such as a calendar heatmap by city, a seasonal line chart and a map, with filters and tooltips.',
      'Arrange them as a Tableau story of five steps, each with its one-line finding as the caption.',
      'Publish it on Tableau Public, and link it in a short post explaining your findings and the data’s limits.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Published a Tableau Public story on [5] years of air quality in [26] Indian cities from CPCB data ([29,000] daily records), showing [Delhi]’s winter PM2.5 at [3x] its monsoon level; [600] views.',
  },
  {
    skill: 'JIRA',
    title: 'Test public websites and track bugs in Jira',
    brief:
      'Test three public websites or apps you use, such as your college site, a food-ordering app or a government portal, by using them normally, and log every bug in a free Jira project. Set up the workflow, filters and dashboard a QA or support team would use. It proves you can write clear, reproducible issues and manage them in Jira.',
    steps: [
      'Create a free Jira project with bug and task issue types, priority and severity fields, and a workflow from open to fixed to verified.',
      'Test each website through its normal screens on a phone and a laptop, and never try to get past logins or security.',
      'Log each bug with steps to reproduce, the expected and actual results, the device and browser, and a screenshot.',
      'Write JQL filters for open high-priority bugs and for bugs by site, and build a dashboard from them.',
      'Report the most serious bugs to each site’s owner through its contact or feedback page, and track any replies in Jira.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Logged [35] reproducible bugs from testing [3] public websites in a free Jira project with a custom workflow, [6] JQL filters and a dashboard; [4] were fixed after I reported them.',
  },
  {
    skill: 'Node.js',
    title: 'A book-issue REST API in Node.js',
    brief:
      'Build a REST API in Node.js and Express for a library’s book issues and returns, with sign-in, validation, tests and a load test. Model it on your college library’s rules, with sample data. It proves you can build a back end that is correct, secure and fast enough.',
    steps: [
      'Design the endpoints for books, members, issues, returns and fines, and write them down as an OpenAPI file first.',
      'Build them with Express and PostgreSQL or MongoDB, with input validation and errors that return proper status codes.',
      'Add sign-in with hashed passwords and JWT, and let only librarians add books or waive fines.',
      'Write tests with Jest and Supertest, and load-test the busiest endpoint with autocannon.',
      'Deploy it on a free hosting tier, and put the code and API docs on GitHub.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built a REST API in Node.js and Express for library book issues with [14] endpoints, JWT sign-in and role checks; [85%] test coverage and [400] requests a second in a load test.',
  },
  {
    skill: 'Cybersecurity',
    title: 'A home security lab and test report',
    brief:
      'Build a small security lab on your own laptop with Kali Linux and a deliberately vulnerable machine such as Metasploitable 2, and test it like a real assessment. You scan, find weaknesses, confirm a few safely and write a report with fixes. Test only machines you own: getting into anyone else’s system without written permission is an offence under the IT Act.',
    steps: [
      'Set up Kali Linux and Metasploitable 2 in VirtualBox on a host-only network that can’t reach the internet or your home devices.',
      'Scan the target with Nmap, list the open services and their versions, and look up known vulnerabilities for each.',
      'Confirm three to five of them safely, such as a default password or an outdated service, and record the exact steps and evidence.',
      'Write a report in the format testers use: a summary, then each finding with its severity, evidence and fix.',
      'Complete ten free beginner rooms on TryHackMe, and list them with what each taught you.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built a home security lab (Kali Linux, Metasploitable 2) and wrote a test report on [9] vulnerabilities found with Nmap, each with its severity, evidence and fix; completed [10] TryHackMe rooms.',
  },
  {
    skill: 'MySQL',
    title: 'Design the database for a coaching centre',
    brief:
      'Design and build a MySQL database for a coaching centre’s students, batches, fees and attendance, filled with sample data you generate. Normalise it, add constraints and indexes, and prove the indexes work. It proves you can design a database properly, not just query one.',
    steps: [
      'Draw an entity-relationship diagram for students, courses, batches, teachers, fees and attendance, and normalise it to third normal form.',
      'Create the tables in the free MySQL Community Server with primary and foreign keys, and unique and check constraints.',
      'Generate made-up data for 5,000 students and a year of attendance with a Python script using Faker.',
      'Write the ten queries the centre would need, such as fees due this month, then use EXPLAIN to add indexes and time each query before and after.',
      'Add a stored procedure that records a fee payment inside a transaction, and a nightly mysqldump backup script.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Designed a [9]-table MySQL database for a coaching centre in third normal form with [5,000] sample students; indexes chosen with EXPLAIN cut the slowest query from [2.4 s] to [40 ms].',
  },
  {
    skill: 'React',
    title: 'An events app for your college club',
    brief:
      'Build a React app where students can browse a club’s events, filter them and sign up, and use it for the club’s next events. You work with components, state, forms and data fetching, and check speed and accessibility. Real sign-ups through your app make it more than a tutorial.',
    steps: [
      'Agree with your club to take sign-ups for its next events through the app, and list the screens you need.',
      'Build it with React and Vite as small components, with search, filters by date and type, and routing with React Router.',
      'Store events and sign-ups in a free back end such as Firebase or Supabase, collecting only what the club needs and letting only organisers read sign-ups.',
      'Test it on phones, fix what Lighthouse reports on accessibility and speed, and deploy it free on Vercel or Netlify.',
      'After the events, count the sign-ups, and write a README with screenshots and what you would build next.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Built a React events app for my college’s coding club with search, filters and sign-ups on Supabase; [320] students signed up for [4] events through it, and it scores [96] for accessibility on Lighthouse.',
  },
  {
    skill: 'Inventory Management',
    title: 'Count and control a kirana store’s stock',
    brief:
      'Help a kirana store, a pharmacy or a family shop take control of its stock: a full count, an ABC analysis and reorder levels for the items that matter. You leave the owner a simple sheet to keep it running. It proves you can manage stock with numbers, not guesswork.',
    steps: [
      'With the owner, count every item on the shelves and in storage on a quiet day, and record quantity, cost and selling price.',
      'Estimate each item’s monthly sales from the owner’s sales records or three months of purchase bills, and run an ABC analysis by sales value.',
      'Set a reorder level for each A and B item from its sales rate and the supplier’s delivery time, plus a small safety stock.',
      'List slow-moving and expired or near-expiry stock with its value, and suggest how to clear it.',
      'Leave the owner a Google Sheet that flags items below their reorder level, and compare stock-outs of top items in the two weeks before and after.',
    ],
    timeNeeded: '2 weekends, plus a check two weeks later',
    resumeLine:
      'Counted and classified [420] items at a family kirana store by ABC analysis and set reorder levels for the top [80]; found [₹35,000] of slow-moving stock and cut stock-outs of top items from [9] to [2] in [2] weeks.',
  },
  {
    skill: 'SQL',
    title: 'Answer cricket questions with SQL',
    brief:
      'Load a public ball-by-ball IPL dataset into a database and answer real questions with SQL, from simple totals to window functions. Cricket data is large and messy, and easy to check against what you already know. It proves you can write correct, readable SQL for analysis.',
    steps: [
      'Download the IPL ball-by-ball and match data from Kaggle, and load it into PostgreSQL or SQLite.',
      'Write 20 questions before you start, such as each team’s economy rate in the death overs by season, or a batter’s strike rate in chases.',
      'Answer them with joins, GROUP BY, CTEs and window functions such as RANK and running totals.',
      'Check five answers against published scorecards to make sure your logic is right.',
      'Put the queries on GitHub with a README showing each question, the query and the result.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Answered [20] analysis questions on [2.6 lakh] IPL deliveries in PostgreSQL with joins, CTEs and window functions, checking results against [5] published scorecards.',
  },
  {
    skill: 'Tally',
    title: 'Keep a sample company’s books in TallyPrime',
    brief:
      'Set up a sample trading company in TallyPrime’s free Educational Mode, with GST, and record a month of its transactions. You create ledgers and stock items, post vouchers and produce the reports an accounts team prepares. It proves you can work in Tally from creating a company to its GST reports.',
    steps: [
      'Install TallyPrime in Educational Mode, which is free but accepts vouchers dated only the 1st, 2nd and 31st of a month, so date your entries to fit.',
      'Create the company with GST details, then about 40 ledgers and 25 stock items with HSN codes and GST rates.',
      'Post 120 vouchers covering purchases, sales, payments, receipts, contra entries, a credit note and a debit note.',
      'Generate the trial balance, profit and loss account, balance sheet, stock summary and GSTR-1 report, and check them against your own working.',
      'Save screenshots of the reports, and a short note on the mistakes you made and how you fixed them.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Set up a sample trading company in TallyPrime with GST, [40] ledgers and [25] stock items, posted [120] vouchers and produced its trial balance, P&L, balance sheet and GSTR-1.',
  },
  {
    skill: 'GST',
    title: 'A quarter’s GST returns for a sample trader',
    brief:
      'Prepare three months of GST returns for a made-up trader from a set of sample invoices, the core work of a junior tax role. You sort sales into the return’s tables, check input tax credit against the purchase statement and work out the tax payable. All invoices are invented, so no real business’s data is used.',
    steps: [
      'Write 90 sample invoices for a made-up trader, with sales to registered and unregistered buyers, inside and outside your state, at current rates such as 5% and 18%.',
      'Sort the sales into the GSTR-1 tables, including B2B, B2C and the HSN summary, in Excel or the free GST Offline Tool.',
      'Build a sample GSTR-2B and match it against your purchase register, marking credit that is missing, mismatched or blocked under section 17(5) of the CGST Act.',
      'Work out each month’s GSTR-3B: output tax, eligible credit and the tax to pay in cash, using credit in the right order.',
      'Write a one-page note on each mismatch and how a real business would sort it out with its supplier.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Prepared [3] months of mock GSTR-1 and GSTR-3B for a sample trader from [90] invoices, matching input tax credit with GSTR-2B and finding [₹4,300] of credit that wasn’t eligible.',
  },
  {
    skill: 'HTML & CSS',
    title: 'A website for a local business or NGO',
    brief:
      'Build a fast, responsive website in plain HTML and CSS for a local business or NGO that has none, such as a tuition centre, a tailor or a clinic. You work from what the owner needs, test on phones and check accessibility. A live site that real customers use is the proof.',
    steps: [
      'Agree the pages and content with the owner, and collect their photos, services, hours and contact details.',
      'Build four or five pages with semantic HTML, CSS Grid and Flexbox, mobile first and without a framework.',
      'Make it accessible with alt text, enough colour contrast, labelled form fields and keyboard navigation.',
      'Host it free on GitHub Pages, and get the Lighthouse scores for performance and accessibility above 90.',
      'Add the site to the business’s Google Business Profile, and ask the owner after a month how many enquiries mentioned it.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Built a responsive [5]-page website in HTML and CSS for a local tuition centre, scoring [98] for accessibility on Lighthouse; it brought [12] enquiries in its first month.',
  },
  {
    skill: 'Figma',
    title: 'Redesign a confusing form, tested with users',
    brief:
      'Redesign a confusing flow you know, such as your university’s exam form or a local restaurant’s online ordering, in Figma as a concept. Test the current version and your prototype with real users, and measure the difference. It proves you can design from evidence, not just make screens look good.',
    steps: [
      'Take screenshots of the current flow, and time five people completing it, noting where they get stuck.',
      'Sketch two or three alternatives on paper, then build wireframes in Figma for the best one.',
      'Make the final screens with components, auto layout and a small style guide, and link them into a clickable prototype.',
      'Test the prototype with five or six different people on the same task, and record the time taken and the errors.',
      'Write a case study on Behance or a free portfolio page showing the problem, the tests and the redesign, clearly marked as a concept.',
    ],
    timeNeeded: '2 weekends',
    resumeLine:
      'Redesigned my university’s exam-form flow in Figma as a concept: [14] screens and a clickable prototype; in tests with [6] students, time to finish fell from [9] to [3] minutes.',
  },
  {
    skill: 'SEO',
    title: 'Grow search traffic for a small website',
    brief:
      'Take a real small website, such as a local business’s, an NGO’s or your own blog, and improve how it shows up in Google search over a few weeks. You find what people search for, fix the pages and measure clicks in Google Search Console. It proves you can do practical SEO and show the results in numbers.',
    steps: [
      'Get access to the site and its Google Search Console with the owner’s permission, and note the last four weeks of clicks, impressions and positions.',
      'List the searches the site should appear for, using Search Console, Google Trends and the related searches on Google’s results page.',
      'Fix each page’s title, description, headings and internal links, and add the missing pages people search for.',
      'Check speed and mobile use with PageSpeed Insights, and fix the main problems it reports.',
      'After four to six weeks, compare clicks, impressions and positions with the baseline, page by page.',
    ],
    timeNeeded: '2 weekends, then 4–6 weeks of tracking',
    resumeLine:
      'Improved [12] pages of a local NGO’s website for search (titles, internal links, speed and new pages); in [6] weeks, Google Search Console clicks rose from [40] to [130] a month.',
  },
  {
    skill: 'Content Writing',
    title: 'Six researched articles, published',
    brief:
      'Write and publish six well-researched articles on a subject you know, such as exam preparation, personal finance for students or your city’s food, on a free blog or for a real website. Edit each one to a style guide and track how they are read. Published work is the proof editors and content leads ask for.',
    steps: [
      'Choose a subject and a reader, and list ten article ideas from questions people actually ask, online and offline.',
      'Write a one-page style guide for yourself covering tone, sentence length, headings and how you cite sources.',
      'Write six articles of 800 to 1,200 words, each with at least three credible sources, and edit each one a day after writing it.',
      'Publish them on a free platform such as Medium or Blogger, or offer them to a college magazine or a local website.',
      'Track reads and reading time for each, and rewrite the weakest article’s opening to see if it does better.',
    ],
    timeNeeded: '3 weekends',
    resumeLine:
      'Wrote and published [6] researched articles of about [1,000] words on [personal finance for students] on Medium, edited to my own style guide; [4,800] reads, and [2] reprinted in my college magazine.',
  },
  {
    skill: 'Social Media Marketing',
    title: 'Grow a club’s or NGO’s Instagram for a month',
    brief:
      'Run the Instagram account of a college club, an NGO or a local business for four weeks with a plan, and measure what works. You study the account, plan content, make posts and Reels, and test timing and formats. It proves you can grow an audience and read the numbers behind it.',
    steps: [
      'Get access from the account owner, and record the last four weeks of followers, reach, saves and shares as a baseline.',
      'Study five similar accounts that do well, and list the formats and topics that get them the most engagement.',
      'Make a four-week content calendar with three or four posts a week and at least one Reel each week, using Canva’s free plan and Instagram’s own editor.',
      'Test one thing at a time, such as posting time or the opening line, and note each result in a sheet.',
      'Compare the four weeks with the baseline, and write down the three things that worked best.',
    ],
    timeNeeded: '4 weeks, about 5 hours a week',
    resumeLine:
      'Ran my college NSS unit’s Instagram for [4] weeks: [16] posts and [5] Reels from a content calendar; followers grew from [480] to [1,150] and average reach per post rose [3x].',
  },
];
