/**
 * The words people put before a colon or dash in a requirement message, and
 * the field each is for (smart-fill.ts; PLAN.md 6.4). They're compared in
 * lower case, without punctuation, and with "&" as "and".
 */

export type MessageField =
  // About the whole post
  | 'company'
  | 'agency'
  | 'industry'
  | 'website'
  | 'about'
  | 'interviewMode'
  | 'interviewRounds'
  | 'applyBy'
  | 'reference'
  | 'contact'
  | 'link'
  | 'mapLink'
  // A walk-in. "Interview" can be when it is, or what kind it is.
  | 'interview'
  | 'date'
  | 'time'
  | 'venue'
  | 'address'
  | 'documents'
  // A role. "Wanted" can also come before something else, and "profile" and
  // "requirement" can name a role or come before points about it.
  | 'title'
  | 'wanted'
  | 'profile'
  | 'requirement'
  | 'openings'
  | 'place'
  | 'pay'
  | 'incentives'
  | 'experience'
  | 'education'
  | 'skills'
  | 'goodSkills'
  | 'languages'
  | 'certificates'
  | 'licence'
  | 'age'
  | 'gender'
  | 'shift'
  | 'jobType'
  | 'workMode'
  | 'department'
  | 'joining'
  | 'bond'
  | 'accommodation'
  | 'travel'
  | 'responsibilities'
  | 'requirements'
  | 'benefits';

const WORDS: Record<MessageField, string> = {
  company:
    'company|company name|name of company|name of the company|organisation|organization|employer|client|client name|hiring company|कंपनी|कंपनी का नाम',
  agency: 'agency|consultancy|consultancy name|placement agency|recruitment agency|hiring partner',
  industry: 'industry|industry type|sector|domain',
  website: 'website|company website|web site',
  about: 'about|about us|about company|about the company|company profile',
  interviewMode: 'interview mode|mode of interview|interview type',
  interviewRounds:
    'interview rounds|interview round|rounds of interview|selection process|interview process|rounds',
  applyBy:
    'last date|last date to apply|last date for apply|last date of application|apply before|apply by|deadline|application deadline|closing date',
  reference: 'job id|job code|job ref|ref|reference|reference no|reference number|req id',
  contact: [
    'contact|contacts|contact us|contact no|contact number|contact person|contact details|contact person name',
    'call|call us|call now|call or whatsapp|call whatsapp|call and whatsapp|phone|phone no|phone number',
    'mobile|mobile no|mobile number|mob|mob no|ph|ph no|hr|hr name|hr contact|hr number|hr no|recruiter',
    'whatsapp|whatsapp no|whatsapp number|whatsapp us|whats app|whatsapp on',
    'email|email id|e mail|mail|mail id|email at|mail to|cv on|resume on',
    'share cv|share your cv|share resume|share your resume|send cv|send resume|send your cv|send your resume|send your resume to',
    'interested candidates|interested candidates can contact|interested candidates can call|interested candidate can call',
    'संपर्क|मोबाइल|फोन',
  ].join('|'),
  link: 'apply|apply here|apply now|apply link|apply online|apply at|application link|link|link to apply|registration link|register here|register|form|form link|google form|click here|click here to apply|job link',
  mapLink: 'map|map link|google map|google maps|location link|venue link|google location',
  interview: 'interview|interviews',
  date: [
    'date|dates|interview date|interview dates|date of interview|walk in date|walk in dates|walkin date',
    'walk in|walkin|walk in interview|walk in drive|drive date|interview on|interview day|interview days',
    'दिनांक',
  ].join('|'),
  time: 'time|interview time|interview timing|interview timings|walk in time|walkin time|reporting time|time of interview|समय',
  venue:
    'venue|venue details|interview venue|walk in venue|walkin venue|interview location|interview address|walk in address|walk in location|venue address|place of interview|स्थल',
  address: 'address|office address|company address|full address|पता',
  documents:
    'documents|documents required|documents needed|required documents|documents to bring|documents to carry|bring|please bring|carry|please carry|things to carry|दस्तावेज',
  title: [
    'position|positions|post|posts|post name|name of post|name of the post|job title|title|designation',
    'job position|open position|open positions|open role|open roles|position name|profile name',
    'opening for|openings for|vacancy for|vacancies for|पद|पद का नाम',
  ].join('|'),
  wanted: [
    'hiring|hiring for|we are hiring|we are hiring for|urgent hiring|urgent hiring for|now hiring',
    'required|urgently required|urgent required|urgent requirement|urgent requirement for|requirement for',
    'urgent opening|current openings|current opening|job openings|job opening|job vacancy|job vacancies',
    'wanted|looking for|we are looking for',
  ].join('|'),
  profile: 'profile|job profile|role|job role|roles',
  requirement: 'requirement|requirements|job requirement|job requirements',
  openings: [
    'vacancy|vacancies|no of vacancy|no of vacancies|number of vacancy|number of vacancies|total vacancy|total vacancies',
    'opening|openings|no of opening|no of openings|number of openings|total openings',
    'no of position|no of positions|number of positions|total positions|no of post|no of posts|number of posts|total posts',
    'seats|no of seats|headcount|no of candidates|candidates required|quantity|qty|रिक्तियां|पदों की संख्या',
  ].join('|'),
  place:
    'location|locations|job location|job locations|work location|work place|place|place of work|place of posting|posting|posting location|city|cities|area|job place|region|स्थान|कार्यस्थल',
  pay: [
    'salary|salary range|salary package|salary offered|monthly salary|salary per month|ctc|ctc range|package',
    'pay|pay scale|payout|stipend|remuneration|compensation|in hand salary|salary in hand|take home|take home salary',
    'earning|earnings|वेतन|सैलरी',
  ].join('|'),
  incentives: 'incentive|incentives|bonus|extra earnings',
  experience:
    'experience|exp|work experience|experience required|required experience|years of experience|total experience|experience level|अनुभव',
  education:
    'qualification|qualifications|education|educational qualification|educational qualifications|education qualification|minimum qualification|min qualification|qualification required|eligibility|degree|academic qualification|योग्यता|शैक्षणिक योग्यता',
  skills:
    'skills|skill|key skills|required skills|skills required|skill required|skill set|skillset|must have skills|mandatory skills|technical skills',
  goodSkills:
    'good to have|good to have skills|preferred skills|added advantage|plus point|nice to have',
  languages:
    'language|languages|language required|languages required|languages known|language known|language skills|भाषा',
  certificates: 'certification|certifications|certificate|certificates|certificates required',
  licence: 'licence|license|driving licence|driving license',
  age: 'age|age limit|age group|age range|age criteria|आयु|उम्र',
  gender: 'gender|male female|male or female|लिंग',
  shift: [
    'shift|shifts|shift timing|shift timings|timing|timings|job timing|job timings|job time',
    'office timing|office timings|office time|working hours|working hour|work timing|work timings|working time',
    'working days|days|duty|duty time|duty timing|duty hours|कार्य समय',
  ].join('|'),
  jobType: 'job type|employment type|type of job|nature of job|type of employment|job nature',
  workMode: 'work mode|mode of work|work type|working mode|job mode',
  department: 'department|dept',
  joining:
    'joining|joining date|date of joining|joining time|notice period|joining period|availability',
  bond: 'bond|service bond|service agreement',
  accommodation: 'accommodation|accomodation|food and accommodation',
  travel: 'travel|travelling|traveling|travel required',
  responsibilities: [
    'responsibilities|responsibility|job responsibilities|key responsibilities|roles and responsibilities',
    'role and responsibilities|role and responsibility|duties|job duties|job description|description|jd',
    'work details|work|work profile|what you will do|कार्य',
  ].join('|'),
  requirements: [
    'must have|requirements and skills|eligibility criteria|criteria|who can apply|desired candidate',
    'desired candidate profile|candidate profile|candidate requirements|what we need',
    'what we are looking for|preference|preferred candidate|preferred candidates',
  ].join('|'),
  benefits: [
    'benefits|perks|perks and benefits|facilities|other benefits|other facilities|what we offer|we offer',
    'additional benefits|salary and benefits|extra benefits|allowances|सुविधाएं',
  ].join('|'),
};

/** "No. of Vacancies" and "no of vacancies", "Roles & Responsibilities" and "roles and…" */
export const labelKey = (text: string): string =>
  text
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const FIELDS: ReadonlyMap<string, MessageField> = new Map(
  (Object.entries(WORDS) as Array<[MessageField, string]>).flatMap(([field, words]) =>
    words.split('|').map((word): [string, MessageField] => [word, field])
  )
);
