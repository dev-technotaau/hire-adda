import type { FaqEntry } from './types';
import { FAQS_EN } from './faqs.en';

/**
 * Hindi translations. Mirror the English `id` set exactly so locale
 * fallback works. Categories, audiences, pageContexts, keywords are
 * inherited from English (only question + answer are per-locale).
 */
const HI_TRANSLATIONS: Record<string, { question: string; answer: string }> = {
  'create-account': {
    question: 'Hire Adda पर खाता कैसे बनाएँ?',
    answer:
      'खाता बनाना सरल और मुफ़्त है। होमपेज पर "Get Started" या "Sign Up" बटन पर क्लिक करें। आप अपने ईमेल और पासवर्ड से रजिस्टर कर सकते हैं या Google/LinkedIn से तुरंत साइन अप कर सकते हैं। रजिस्टर होने के बाद, आपकी प्रोफ़ाइल — कौशल, अनुभव और जॉब प्राथमिकताओं — को पूरा करने के लिए चरण-दर-चरण मार्गदर्शन मिलेगा।',
  },
  'forgot-password': {
    question: 'अपना पासवर्ड कैसे रीसेट करें?',
    answer:
      'यदि आप पासवर्ड भूल गए हैं, तो लॉगिन पेज पर "Forgot Password" क्लिक करें। अपने खाते से जुड़ा ईमेल या अपना verified मोबाइल नंबर दर्ज करें — हम आपको 6-अंकीय रीसेट कोड भेजेंगे: ईमेल पर, या आपके मोबाइल पर SMS से। यह कोड अपने नए पासवर्ड के साथ दर्ज करें। ईमेल से भेजा गया कोड 1 घंटे तक और SMS से भेजा गया कोड 10 मिनट तक मान्य रहता है। यदि कोड न मिले तो स्पैम फ़ोल्डर देखें या सहायता टीम से संपर्क करें।',
  },
  'delete-account': {
    question: 'मैं अपना खाता कैसे हटाऊँ?',
    answer:
      'Settings → Account में "Danger Zone" → "Delete Account" पर जाएँ और अपने पासवर्ड या कोड से पुष्टि करें। आप साइन आउट हो जाएँगे, नियोक्ता आपको खोज नहीं पाएँगे, और आगे कोई शुल्क नहीं लगेगा। आपका खाता 30 दिनों के भीतर हमेशा के लिए हटा दिया जाता है: सही तारीख आपको पेज पर और ईमेल में बताई जाती है। तब तक आप साइन इन करके "Keep my account" चुन सकते हैं। हम केवल वही रखते हैं जो कानून माँगता है, जैसे इनवॉइस और भुगतान के रिकॉर्ड।',
  },
  'contact-support': {
    question: 'सहायता टीम से कैसे संपर्क करें?',
    answer:
      'आप कई माध्यमों से हमसे संपर्क कर सकते हैं — ईमेल: support@hireadda.in, टोल-फ्री फोन: +91 1762469136 (सोम–शुक्र, 9 AM – 6 PM IST), या Contact पेज पर सीधा संदेश भेजें। लॉगिन किए गए उपयोगकर्ताओं के लिए इन-ऐप चैट भी उपलब्ध है। हम आम तौर पर 24 घंटे के भीतर जवाब देते हैं।',
  },
  'mobile-app': {
    question: 'क्या Hire Adda का मोबाइल ऐप है?',
    answer:
      'हम Android और iOS दोनों के लिए नेटिव ऐप पर काम कर रहे हैं — Q3 2026 में लॉन्च की उम्मीद है। फ़िलहाल वेबसाइट पूरी तरह मोबाइल-रेस्पॉन्सिव है और मोबाइल ब्राउज़र पर बेहतरीन काम करती है। होम स्क्रीन पर ऐप-जैसे अनुभव के लिए "Add to Home Screen" का इस्तेमाल कर सकते हैं। ब्राउज़र पुश नोटिफ़िकेशन भी समर्थित हैं।',
  },
  'languages-supported': {
    question: 'Hire Adda कौन-कौन सी भाषाओं का समर्थन करता है?',
    answer:
      'Hire Adda अभी अंग्रेज़ी में पूर्ण रूप से उपलब्ध है। हिन्दी, तमिल, तेलुगु, बंगाली और मराठी UI अनुवाद 2026 में रोल-आउट हो रहे हैं। जॉब विवरण, एप्लिकेशन और सर्च किसी भी भाषा में काम करते हैं — हमारा मैचिंग इंजन सभी प्रमुख भारतीय भाषाओं की क्वेरी समझता है। FAQ अपनी पसंदीदा भाषा में पढ़ने के लिए हेल्प सेंटर के भाषा-चयनकर्ता का उपयोग करें।',
  },
  'who-is-it-for': {
    question: 'Hire Adda किसके लिए बना है?',
    answer:
      'Hire Adda तीन समुदायों की सेवा करता है — (1) नौकरी ढूँढ़ने वाले उम्मीदवार (फ्रेशर से सीनियर लीडर तक, हर इंडस्ट्री में), (2) नियोक्ता और भर्ती टीमें (पहली नौकरी पोस्ट करने वाले स्टार्टअप से लेकर सैकड़ों रिक्तियाँ संभालने वाले एंटरप्राइज़ तक), और (3) रिक्रूटमेंट-वेंडर एजेंसियाँ जो क्लाइंट के लिए उम्मीदवार खोजती हैं। हर समुदाय के लिए अलग डैशबोर्ड, प्लान और सहायता प्रवाह है।',
  },
  'two-factor-auth': {
    question: 'Two-Factor Authentication (2FA) कैसे चालू करें?',
    answer:
      'Settings → Security → Two-Factor Authentication खोलें। किसी भी authenticator ऐप (Google Authenticator, Authy, 1Password, Microsoft Authenticator) से QR कोड स्कैन करें और 6-अंकीय कोड दर्ज करें। हम backup codes भी जनरेट करेंगे — डिवाइस खोने की स्थिति के लिए सुरक्षित जगह सहेजें। पासवर्डलेस साइन-इन के लिए passkey (Face ID, Touch ID, Windows Hello) भी रजिस्टर कर सकते हैं।',
  },
  'trust-device': {
    question: '"Trust this device for 30 days" विकल्प क्या करता है?',
    answer:
      '2FA सत्यापन के बाद इसे चुनने पर वर्तमान ब्राउज़र पर एक सुरक्षित कुकी सेट हो जाती है। उसी ब्राउज़र से 30 दिनों तक होने वाले अगले साइन-इन में 2FA प्रॉम्प्ट छूट जाता है। यह कुकी केवल उसी ब्राउज़र पर मान्य है — अलग डिवाइस, incognito विंडो या नए ब्राउज़र पर 2FA फिर पूछा जाएगा। Settings → Security से ट्रस्ट किए गए डिवाइसेज़ रिवोक किए जा सकते हैं।',
  },
  'sessions-revoke': {
    question: 'सक्रिय सत्र (active sessions) कैसे देखें और रद्द करें?',
    answer:
      'Settings → Security → Active Sessions में आपके खाते में लॉगिन किए गए हर डिवाइस/ब्राउज़र की लिस्ट IP, स्थान (शहर-स्तर) और अंतिम-सक्रिय समय के साथ दिखती है। किसी भी सत्र के पास "Revoke" क्लिक करके उसे तुरंत साइन-आउट करें, या "Revoke all other sessions" से वर्तमान ब्राउज़र को छोड़कर बाकी सब रद्द करें। फ़ोन गुम होने जैसी स्थितियाँ यहीं संभाली जाती हैं।',
  },
  'lost-mfa-device': {
    question: 'मेरा authenticator डिवाइस खो गया — खाता कैसे रिकवर करें?',
    answer:
      '2FA प्रॉम्प्ट पर "Can\'t access authenticator?" → अपना पासवर्ड दर्ज करें → "Send Recovery Code" क्लिक करें। हम आपके खाते के ईमेल पर 6-अंकीय कोड भेजेंगे। उसे दर्ज करने पर 2FA अक्षम हो जाएगा और आप साइन-इन कर सकेंगे। तुरंत 2FA फिर से सक्षम करें। आपकी सुरक्षा के लिए, पासवर्ड रीसेट के बाद 24 घंटे तक यह उपलब्ध नहीं रहता। शुरू में 2FA सक्षम करते समय सहेजे गए backup codes में से किसी एक का भी उपयोग किया जा सकता है — हर backup code केवल एक बार चलता है।',
  },
  'data-privacy': {
    question: 'Hire Adda मेरी व्यक्तिगत जानकारी की सुरक्षा कैसे करता है?',
    answer:
      'हम भारत के Digital Personal Data Protection (DPDP) अधिनियम का पालन करते हैं और OWASP Top 10 सर्वोत्तम प्रथाओं का अनुसरण करते हैं। डेटा transit (TLS 1.3) और rest दोनों में encrypted है। संवेदनशील फ़ील्ड (मोबाइल नंबर, सैलरी, संपर्क विवरण) कभी सार्वजनिक API में नहीं लौटाए जाते — नियोक्ताओं को देखने के लिए विशेष entitlement (जैसे CV unlock) चाहिए। Settings से कभी भी अपना डेटा निर्यात या डिलीट कर सकते हैं।',
  },
  'candidate-apply-job': {
    question: 'प्लेटफ़ॉर्म पर जॉब के लिए आवेदन कैसे करें?',
    answer:
      'प्रोफ़ाइल बनाने के बाद, सर्च बार से जॉब्स ब्राउज़ करें या डैशबोर्ड पर क्यूरेट की गई लिस्टिंग देखें। पसंदीदा जॉब मिले तो विवरण पेज पर "Apply" क्लिक करें — आपकी प्रोफ़ाइल और रिज़्यूमे नियोक्ता को साझा किया जाएगा। "Quick Apply" चालू करके सहेजी गई प्रोफ़ाइल से एक क्लिक में कई पदों पर आवेदन कर सकते हैं।',
  },
  'candidate-update-profile': {
    question: 'अपनी प्रोफ़ाइल कैसे अपडेट करें?',
    answer:
      'खाते में लॉगिन करें और डैशबोर्ड से प्रोफ़ाइल पेज पर जाएँ। आप किसी भी समय व्यक्तिगत जानकारी, अनुभव, शिक्षा, कौशल और प्राथमिकताएँ संपादित कर सकते हैं। "Edit Profile" क्लिक करके बदलाव करें — सहेजना न भूलें। अद्यतन प्रोफ़ाइल हमारे मैचिंग इंजन को आपके लिए बेहतर अवसर खोजने में मदद करती है।',
  },
  'candidate-resume-upload': {
    question: 'मैं कौन-से रिज़्यूमे फ़ॉर्मैट अपलोड कर सकता हूँ?',
    answer:
      'अपना CV PDF या DOCX (अधिकतम 10 MB) में अपलोड करें। हमारा Document AI parser आपकी कार्य-सूची, शिक्षा और कौशल स्वतः निकालता है — सहेजने से पहले सुझाए गए फ़ील्ड समीक्षा करें। प्रोफ़ाइल पर एक से अधिक रिज़्यूमे संस्करण रख सकते हैं और हर एप्लिकेशन के साथ चुन सकते हैं कि कौन-सा भेजना है। टिप: स्पष्ट सेक्शन हेडिंग वाला structured PDF सबसे सटीक parse होता है।',
  },
  'candidate-premium-benefits': {
    question: 'Candidate Premium (₹199) में क्या-क्या शामिल है?',
    answer:
      'Candidate Premium ₹199 (एक-बार) में 30 दिनों के लिए, या ₹499 में 3 महीनों के लिए मिलता है। इसमें ऐसी matching है जो आपको समझती है: हर job पर Match Coach (आपकी प्रोफ़ाइल से हर requirement की जाँच, आपका match किस वजह से कम है, कौन-से steps उसे बढ़ाएँगे और हर step से score कितना होगा, apply करें या नहीं, और तैयार application note), good match से एक step दूर की jobs, आपके target role के skill gaps, हर list में आपकी priorities, match से और उन jobs से search जिनके लिए आप qualify करते हैं, और job के applicants में आपकी स्थिति। सबसे पहले खबर: 70% या उससे अधिक fit होने वाली jobs तुरंत app, push, email और WhatsApp पर (दिन में 3 तक, quiet hours का ध्यान रखते हुए)। सबसे पहले दिखें: recruiter searches में Top Visibility, employers की lists में बराबर fit वालों से आगे, 7 दिन का Profile Boost (3 महीने वाले विकल्प में 21 दिन) और Verified Badge (ID verify होने पर)। Premium Resume Builder (सभी 15 templates और पूरा design control) और हर महीने 5 AI resume parses, साथ ही hiring करने वालों से सीधी बात: shortlist होने पर recruiter का contact, जिन jobs पर यह सुविधा है वहाँ Call या WhatsApp HR, और Priority WhatsApp सहायता (+91 80540 50551 पर chat)।',
  },
  'candidate-premium-three-months': {
    question: 'क्या Candidate Premium एक महीने से ज़्यादा के लिए मिलता है?',
    answer:
      'हाँ। Candidate Premium ₹199 में 30 दिनों के लिए, या ₹499 में 3 महीनों (90 दिन) के लिए मिलता है, जो हर महीने अलग-अलग लेने से ₹98 कम है। Plan और उसके सारे benefits वही हैं, और credits तीन गुना: Profile Boost 7 की जगह 21 दिन, और 15 AI resume parses (हर महीने 5)। भुगतान एक ही बार होता है और plan अपने-आप renew नहीं होता। Premium चलते हुए दोबारा लेने पर नए दिन आपके बचे हुए दिनों के बाद जुड़ते हैं, इसलिए कोई दिन बेकार नहीं जाता।',
  },
  'whatsapp-support-channel': {
    question: 'WhatsApp सहायता से कैसे संपर्क करें?',
    answer:
      'WhatsApp Support शामिल करने वाले plans — Candidate Premium (₹199), Employer Standard (₹499), Employer Premium (₹999), CV Pro (₹3999), Assisted Hiring (quote के अनुसार कीमत), और Vendor Connect (₹499 हर 15 दिन) — को हमारे dedicated WhatsApp support नंबर का एक्सेस मिलता है: +91 80540 50551 (https://wa.me/918054050551)। उपलब्धता: सोम-शनि, 9 AM – 9 PM IST। Premium / Priority tiers को तेज़ जवाब मिलते हैं (आम तौर पर 30 मिनट के भीतर); standard tier कुछ घंटों में जवाब देता है। सदस्यता लेने के बाद नंबर आपके dashboard पर दिखाया जाता है।',
  },
  'candidate-applications-track': {
    question: 'मैं अपनी एप्लिकेशन को कैसे ट्रैक करूँ?',
    answer:
      'Dashboard → Applications खोलें। हर पंक्ति में रोल, कंपनी, वर्तमान स्थिति (Applied / Reviewed / Shortlisted / Interview / Hired / Rejected) और नवीनतम अपडेट का समय दिखाई देता है। किसी भी एप्लिकेशन पर क्लिक करके पूरी timeline देखें — नियोक्ता-side notes (जब साझा हों) और आपके screening प्रश्नों के उत्तर भी। हर स्थिति बदलाव पर ईमेल + पुश नोटिफ़िकेशन भेजे जाते हैं।',
  },
  'candidate-profile-visibility': {
    question: 'क्या मैं अपनी मौजूदा कंपनी से प्रोफ़ाइल छिपा सकता हूँ?',
    answer:
      'हाँ — Settings → Privacy → "Hide profile from selected employers" से विशिष्ट कंपनी खातों (और उस कंपनी के डोमेन के किसी भी उपयोगकर्ता) को CV-database searches में आपकी प्रोफ़ाइल देखने से रोक सकते हैं। "Make profile private" से प्रोफ़ाइल पूरी तरह छिपाई जा सकती है — केवल उन जॉब्स में दिखेगी जिनके लिए आप स्वयं आवेदन करेंगे। उस नियोक्ता के साथ आपका एप्लिकेशन इतिहास प्रभावित नहीं होता।',
  },
  'candidate-job-alerts': {
    question: 'जॉब अलर्ट कैसे काम करते हैं?',
    answer:
      'जॉब्स पेज पर चलाई गई किसी भी सर्च को Job Alert के रूप में सहेजें — हम मेल पर रोज़, साप्ताहिक या तत्काल नए मैचिंग रोल्स भेजेंगे (आप चुनें)। अलर्ट आपके फ़िल्टर का सटीक पालन करते हैं: कौशल, स्थान, अनुभव, work mode, salary range। Dashboard → Job Alerts से कभी भी पॉज़/मैनेज करें। यदि 30 दिनों तक किसी अलर्ट पर क्लिक नहीं किया, तो वे स्वतः रुक जाते हैं।',
  },
  'candidate-recommendations': {
    question: 'जॉब सिफ़ारिशें कैसे जनरेट होती हैं?',
    answer:
      'सिफ़ारिशें Hire Adda के match engine से आती हैं। यह हर खुली जॉब को आपकी प्रोफ़ाइल से नौ हिस्सों पर 0 से 100 तक score करता है: role, skills, experience, location, field, salary, job type, work mode और education, और 45 या उससे ज़्यादा score वाली जॉब्स, सबसे अच्छी पहले, सुझाता है। आप जो करते हैं वह भी गिना जाता है: जिन जॉब्स पर आपने apply किया या जिन्हें मना किया, वे हटा दी जाती हैं; जैसी जॉब्स आप save, apply या search करते हैं, और जिन companies को आप follow करते हैं उनकी जॉब्स, ऊपर आती हैं; जिन roles, companies और जगहों को आप मना करते हैं, वे नीचे जाती हैं। सूची अधिक से अधिक हर 10 मिनट में एक बार नई बनती है, और Recommendations पेज का Refresh बटन सबसे नई सूची लाता है। Candidate Premium के साथ आप यह भी बता सकते हैं कि आपके लिए क्या सबसे ज़रूरी है, जैसे salary, remote काम या अगला कदम, और क्रम उसी के हिसाब से बनता है।',
  },
  'candidate-interview-prep': {
    question: 'क्या Hire Adda इंटरव्यू तैयारी में मदद करता है?',
    answer:
      'हाँ, अगर आप फ्रेशर हैं: Candidate Premium के Fresher toolkit में Interview Prep मिलता है। इसमें HR round और आपके रोल के आम सवाल, हर सवाल क्यों पूछा जाता है और उसका जवाब कैसे दें, और आपकी प्रोफ़ाइल से बना “tell me about yourself” का ड्राफ़्ट होता है। यह आपके डैशबोर्ड के मेन्यू में है। Hire Adda इंटरव्यू शेड्यूल नहीं करता: इंटरव्यू नियोक्ता आपसे सीधे तय करते हैं। आपका अनुभव जितना भी हो, तैयारी के लिए जॉब पेज पढ़ें कि नियोक्ता ने क्या माँगा है (कौशल, अनुभव, रोल का विवरण, और salary जब वे बताते हैं), और कंपनी पेज पर उसकी प्रोफ़ाइल, ऑफ़िस की तस्वीरें और वहाँ काम करने के बारे में लोगों के लिखे reviews देखें। Applications में आप देख सकते हैं कि हर एप्लिकेशन किस स्थिति में है, और जब कोई नियोक्ता आपको shortlist करता है, तो एप्लिकेशन में recruiter का contact दिखता है ताकि आप उनसे सीधे बात कर सकें।',
  },
  'employer-post-job': {
    question: 'नियोक्ता के रूप में जॉब कैसे पोस्ट करें?',
    answer:
      'नियोक्ता के रूप में रजिस्टर करें और कंपनी प्रोफ़ाइल पूरी करें — कंपनी का नाम, विवरण, उद्योग और स्थान। verify होने के बाद Employer Dashboard पर "Post a Job" क्लिक करें। शीर्षक, विवरण, आवश्यक कौशल, salary range आदि भरें। गुणवत्ता सुनिश्चित करने के लिए संक्षिप्त मॉडरेशन समीक्षा के बाद आपकी listing लाइव हो जाएगी।',
  },
  'employer-free-plan': {
    question: 'Free Job Post प्लान (₹0) में क्या मिलता है?',
    answer:
      'Free प्लान में 1 जॉब पोस्ट 7 दिनों तक लाइव, अधिकतम 50 एप्लिकेशन, 1 स्थान, बेसिक कैंडिडेट डैशबोर्ड एक्सेस और स्टैंडर्ड लिस्टिंग विज़िबिलिटी मिलती है। हर आवेदक का match उसके मुख्य कारणों और सबसे बड़ी कमी के साथ दिखता है, आप आवेदकों को best match के क्रम में देख सकते हैं, और job coach बताता है कि आपकी जॉब को सबसे ज़्यादा क्या सीमित कर रहा है। employer onboarding पूरा होने पर यह स्वतः मिलता है — कार्ड की ज़रूरत नहीं। नवीनीकरण भुगतान के साथ है; लंबी validity, ज़्यादा application cap, आपकी जॉब से मेल खाते लोगों के लिए CV unlocks, और पूरा applicant breakdown व job coach पाने के लिए कभी भी Standard (₹499) या Premium (₹999) में अपग्रेड करें।',
  },
  'employer-cv-database': {
    question: 'CV Database (Talent Vault) क्या है और कैसे काम करता है?',
    answer:
      'CV Database उन कैंडिडेट प्रोफ़ाइलों का सर्च करने योग्य इंडेक्स है जिन्हें employers ढूँढ सकते हैं। skills, location, experience, salary, last-active, education आदि से फ़िल्टर करें, और किसी भी सर्च को इस आधार पर क्रम दें कि हर व्यक्ति आपकी किसी जॉब से कितना मेल खाता है — minimum-match फ़िल्टर और हर रिज़ल्ट पर मुख्य कारणों के साथ। हर प्लान में तय संख्या में "CV unlocks" मिलते हैं — किसी कैंडिडेट का संपर्क (ईमेल + फ़ोन) देखने पर एक unlock खर्च होता है। CV Lite = 200 unlocks, CV Pro = 500, CV Enterprise = 1000+ (custom)। CV Pro और Enterprise में advanced filters, हर प्रोफ़ाइल पर पूरा breakdown, every-must-have और close-fit फ़िल्टर, आपकी जॉब की hiring priorities के अनुसार क्रम, और strong fits गिनने वाले saved-search alerts मिलते हैं।',
  },
  'employer-matching-plans': {
    question: 'Standard और Premium जॉब प्लान matching में क्या जोड़ते हैं?',
    answer:
      'हर प्लान में हर आवेदक का match उसके मुख्य कारणों के साथ दिखता है। Standard (₹499) में पूरा applicant breakdown मिलता है — हर requirement पूरी, लगभग पूरी या अधूरी, एक verdict, और जॉब में वह एक बदलाव जो उन्हें सबसे ज़्यादा ऊपर ले जाए — साथ ही job coach (आपकी जॉब को क्या सीमित करता है और कौन से बदलाव ज़्यादा लोगों तक पहुँचेंगे, हर एक के स्कोर के साथ) और hiring priorities, जो आपके आवेदकों और matches को आपके हिसाब से क्रम देती हैं। Premium (₹999) में close fits (वे लोग जो जॉब में एक बदलाव से अच्छे match बन जाएँ), 80%+ matches के लिए तुरंत alerts, समान जॉब्स से तुलना (सिर्फ़ bands में, कभी नाम नहीं), और बराबर fit वाले कैंडिडेट matches में आपकी जॉब सबसे पहले — ये भी मिलते हैं। Standard या Premium पर पोस्ट की गई जॉब को ये सुविधाएँ उसके पूरे समय तक मिलती हैं।',
  },
  'employer-applications-cap': {
    question: 'मेरी जॉब का applications cap पूरा होने पर क्या होता है?',
    answer:
      'नई एप्लिकेशन ब्लॉक हो जाती हैं — candidates को "Job is full" संदेश दिखता है। आप प्राप्त सभी एप्लिकेशन देख और shortlist कर सकते हैं। Free = 50, Standard = 250, Premium = unlimited cap। mid-cycle अपग्रेड पर उस listing का cap तुरंत हटा दिया जाता है। Cap हर-जॉब-पर है (खाता-स्तर पर नहीं) और जॉब को re-post करने पर रीसेट होता है।',
  },
  'employer-team-multi-seat': {
    question: 'क्या मेरी कंपनी के कई recruiter एक ही खाता साझा कर सकते हैं?',
    answer:
      'हाँ — Dashboard → Team से teammates आमंत्रित करें। CV Enterprise प्लान multi-seat sharing शामिल करते हैं: आमंत्रित लोग RECRUITER या ADMIN सदस्य बनते हैं और कंपनी के साझा CV-unlock + search-result quota pool से उपयोग करते हैं। निचले प्लान (Standard, Premium, CV Lite, CV Pro) एकल-seat ही हैं। मालिक कभी भी ownership ट्रांसफ़र या seat revoke कर सकते हैं।',
  },
  'employer-assisted-hiring': {
    question: 'Assisted Hiring कैसे काम करता है और इसकी कीमत क्या है?',
    answer:
      'Assisted Hiring की कीमत आपकी ज़रूरत के हिसाब से तय होती है। Quote form पर (Pricing → Assisted Hiring → Get a quote) बताइए कि आप किन roles के लिए hiring कर रहे हैं: हर role की vacancies, level और salary band, location और काम का तरीका, और कब तक लोग चाहिए। हमारा specialist आमतौर पर 24 घंटे के भीतर एक custom offer भेजता है, जिसमें कीमत और हर role के लिए वादा किए गए matched candidates होते हैं (कितने, यह role के level और vacancies पर निर्भर करता है: quote form पर आमतौर पर मिलने वाली संख्या दिखती है)। Offer की तारीख से पहले उसे accept करके भुगतान करें, फिर हर role का brief भरें और call के लिए समय चुनें। हम Hire Adda और उसके बाहर से candidates source और screen करते हैं और उन्हें batches में Hire Adda पर deliver करते हैं: हर CV देखें और download करें, feedback दें, सबको spreadsheet में या सारी CVs एक ZIP में export करें, और हर role के लिए एक बार और candidates मांगें। Job post की ज़रूरत नहीं है। Service भुगतान से default रूप से 5 दिन चलती है, और आपका specialist इसे बढ़ा सकता है। सब कुछ Dashboard → Assisted Hiring पर track करें।',
  },
  'employer-urgent-badge': {
    question: 'Urgent Hiring Badge कैसे काम करता है?',
    answer:
      'Premium ₹999 प्लान में उपलब्ध। पोस्ट करते समय जॉब को URGENT या IMMEDIATE मार्क करने पर listing कार्ड पर लाल Urgent बैज लगता है, candidate searches में +20 ranking boost मिलता है, और candidate dashboards के Urgent jobs widget में दिखता है। पहली hire पर या जॉब की validity समाप्त होने पर बैज स्वतः हट जाता है।',
  },
  'employer-verification': {
    question: 'अपनी कंपनी कैसे verify कराएँ?',
    answer:
      'Settings → Verification → GST सर्टिफ़िकेट, PAN और कंपनी-डोमेन ईमेल प्रमाण जमा करें। हमारी टीम 1–2 कार्यदिवस में समीक्षा करती है। Verified कंपनियों को हर जॉब listing, कंपनी प्रोफ़ाइल पेज और recruiter outreach पर हरा checkmark मिलता है — हमारे डेटा में verified listings पर candidate विश्वास ~40% अधिक application rate देता है।',
  },
  'employer-screening-questions': {
    question: 'क्या मैं अपनी जॉब में screening प्रश्न जोड़ सकता हूँ?',
    answer:
      'हाँ — जॉब पोस्ट या edit करते समय "Screening Questions" तक scroll करें और 10 तक custom प्रश्न (text, multiple choice, yes/no) जोड़ें। किसी को required (आवेदन करने के लिए ज़रूरी) या deal-breaker (गलत उत्तर पर auto-reject) मार्क करें। candidates apply form पर आपके प्रश्न देखते हैं; उत्तर एप्लिकेशन विवरण पेज पर आते हैं ताकि आप पूरी CV देखने से पहले pre-qualify कर सकें।',
  },
  'employer-analytics': {
    question: 'कौन-से analytics उपलब्ध हैं?',
    answer:
      'Analytics पेज में सात tabs हैं: Overview (अभी आपकी टीम को क्या करना है), आपकी सभी jobs साथ-साथ (visits, applications, shortlisted, hired), applicants को कितनी जल्दी जवाब मिलता है और वे कहाँ तक पहुँचते हैं, CV database में आपकी टीम का काम, आपका company page, टीम और प्लान, और services। कोई भी तारीखें चुनें और उनकी तुलना पिछली अवधि या एक साल पहले से करें। एक tab CSV में, या सभी tabs Excel में download करें। यह हर प्लान में मिलता है; team members को वही tabs दिखते हैं जो उनकी role में हैं।',
  },
  'vendor-what-is': {
    question: 'Vendor Connect क्या है और किसके लिए है?',
    answer:
      'Vendor Connect recruitment agencies, staffing partners और स्वतंत्र recruiters के लिए है जो कई client कंपनियों के लिए candidates खोजते हैं। Employer के रूप में register करें (या अपने मौजूदा employer account में sign in करें) और employer pricing पेज से ₹499 हर 15 दिन (auto-renewed) में Vendor Connect subscribe करें। आप /employer/vendor/employers पर employer marketplace में Hire Adda के हर employer को देख सकते हैं, और हर 15-दिन के cycle में 30 employer connects मिलते हैं: एक connect किसी employer की contact details हमेशा के लिए unlock कर देता है। आपकी company verified होने और vendor profile live होने के बाद, आप हमारी public Vendor Directory में listed होते हैं और अपने specialisations से मेल खाने वाली कंपनियों से routed hiring leads पाते हैं। सब कुछ /employer/vendor पर vendor hub में है, और आप कभी भी रद्द कर सकते हैं।',
  },
  'vendor-receive-leads': {
    question: 'मुझे hiring leads कैसे मिलते हैं?',
    answer:
      'दो तरीके हैं। आपके पास आने वाले leads: /employer/vendor/profile पर अपनी vendor profile में specialisations (जैसे IT, BFSI, healthcare), service स्थान और उद्योग सेट करें। जब कंपनियाँ "Find Recruitment Partners" से आपके मेल खाते मानदंडों के साथ खोजती हैं, तो आप directory में दिखते हैं और वे आपको सीधे hiring requirement भेज सकती हैं। यह पूरे रोल विवरण और उनकी संपर्क जानकारी के साथ /employer/vendor/leads पर आपके lead inbox में आता है, और इसमें कोई connect नहीं लगता। जिन employers तक आप खुद पहुँचते हैं: /employer/vendor/employers पर employer marketplace में Hire Adda का हर employer है, चाहे वह hiring कर रहा हो या नहीं, और /employer/vendor/jobs पर job board उनके open roles दिखाता है। किसी employer का contact person, email और phone unlock करने के लिए एक employer connect खर्च करें; वह unlocked रहता है, इसलिए उनकी बाकी jobs पर कुछ और नहीं लगता।',
  },
  'vendor-employer-connects': {
    question: 'Employer connects क्या हैं?',
    answer:
      'Employer connects वे credits हैं जिनसे Vendor Connect में employers unlock होते हैं। /employer/vendor/employers पर employer marketplace में Hire Adda का हर employer दिखता है, लेकिन उनका contact person, email और phone तब तक छिपा रहता है जब तक आप connect नहीं करते। एक connect किसी employer को हमेशा के लिए unlock करता है: marketplace से या job board पर उनकी किसी भी job से उन्हें दोबारा खोलने पर कुछ नहीं लगता। हर 15-दिन के cycle में 30 connects मिलते हैं। बचे हुए connects cycle खत्म होने पर समाप्त हो जाते हैं, आगे नहीं जुड़ते, और बची संख्या marketplace, job board और Billing → Credits पर दिखती है। बिना email या phone वाले employer पर कभी connect खर्च नहीं होता। Connect करने के लिए verified company और vendor profile चाहिए, और employer को बताया जाता है कि किस agency ने connect किया।',
  },
  'vendor-priority-leads': {
    question: 'Priority Access to New Leads कैसे काम करता है?',
    answer:
      'Vendor Connect सब्सक्राइबर्स को कंपनी द्वारा देखे जाने वाले matching score में +5 ranking बोनस मिलता है, तो आप उनकी candidate vendors की preview list में ऊपर दिखते हैं। प्राथमिकता overlap quality (कौशल + स्थान + उद्योग) के अनुसार होती है तो एक perfect-match basic vendor एक unrelated priority vendor से ऊपर रहेगा। Leads exclusive नहीं हैं — एक रोल के लिए कई vendors से संपर्क किया जा सकता है।',
  },
  'vendor-public-listing': {
    question: 'मेरी agency प्रोफ़ाइल सार्वजनिक रूप से कहाँ दिखती है?',
    answer:
      'जिन active subscribers की company verified है, वे public /vendors directory में दिखाई देते हैं (कोई भी ब्राउज़ कर सकता है, Google पर index होती है) और /vendors/{slug} पर dedicated profile पेज होती है — आपकी specialisations, स्थान, team size और (वैकल्पिक) testimonials दिखाते हुए। Employer Dashboard → Vendor → Business Profile से public profile संपादित करें — content moderation समीक्षा के बाद कुछ ही मिनटों में बदलाव लाइव हो जाते हैं।',
  },
  'vendor-cancel': {
    question: 'Vendor Connect कैसे रद्द करें?',
    answer:
      'Billing → Subscriptions → Vendor Connect → "Cancel auto-renew" खोलें। आपकी access उस 15-दिन के cycle के अंत तक जारी रहती है जिसका आपने भुगतान किया है, फिर समाप्त हो जाती है: नए leads मिलना बंद हो जाता है, और बचे हुए employer connects भी साथ में समाप्त हो जाते हैं (वे कभी आगे नहीं जुड़ते)। जिन employers से आप connect कर चुके हैं वे connected रहते हैं, इसलिए दोबारा subscribe करने पर उनकी contact details बिना नए connect के वापस आ जाती हैं। Subscriptions के बीच आपकी profile और history सुरक्षित रहती है।',
  },
  'billing-gst': {
    question: 'क्या GST मूल्य में शामिल है?',
    answer:
      'हाँ — सभी सूचीबद्ध प्लान 18% GST सहित हैं। भुगतान के बाद HSN code 998314 के साथ tax invoice स्वतः जनरेट होकर आपको ईमेल हो जाता है। Invoices Billing → Invoices से कभी भी PDF में डाउनलोड कर सकते हैं। Input tax credit के लिए checkout पर "Get a GST invoice" चुनें और अपनी कंपनी GSTIN जोड़ें — invoice पर आपकी GSTIN होगी। Refund होने पर invoice के against एक credit note जारी होता है।',
  },
  'billing-payment-methods': {
    question: 'आप कौन-से भुगतान माध्यम स्वीकार करते हैं?',
    answer:
      'UPI (Google Pay / PhonePe / Paytm / BHIM / कोई भी UPI ऐप), सभी प्रमुख क्रेडिट/डेबिट कार्ड (Visa, Mastercard, RuPay, Amex), 50+ भारतीय बैंकों से netbanking, मोबाइल वॉलेट (Paytm, MobiKwik, Freecharge), और ₹3,000 से ऊपर कार्ड पर EMI। Non-INR मुद्राओं के लिए international cards भी (auto-FX)। भुगतान Razorpay द्वारा process होते हैं — हम कार्ड विवरण store नहीं करते।',
  },
  'billing-cancel-refund': {
    question: 'क्या खरीद के बाद प्लान रद्द करके refund पा सकते हैं?',
    answer:
      'खरीद के 2 दिनों के भीतर refund अनुरोध कर सकते हैं — बशर्ते कोई quota उपयोग न किया हो (कोई CV unlock, paid plan पर कोई job post, कोई Assisted Hiring कॉल scheduled नहीं)। 2 दिनों के बाद या उपयोग के बाद plans non-refundable हैं, लेकिन भविष्य के charges रोकने के लिए कभी भी auto-renew रद्द कर सकते हैं और validity समाप्त होने तक प्लान का उपयोग जारी रख सकते हैं। पूर्ण शर्तों के लिए Refund Policy देखें।',
  },
  'billing-recurring': {
    question: 'क्या आप recurring payments का समर्थन करते हैं?',
    answer:
      'हाँ — Vendor Connect (₹499 हर 15 दिन) Razorpay eMandate (cards) या UPI AutoPay (UPI) के माध्यम से हर 15 दिन auto-renew होता है। अन्य plans उसी विंडो पर वैकल्पिक auto-renew समर्थन करते हैं। Billing → Subscriptions से कभी भी auto-renew रद्द करें; रद्दीकरण भविष्य के charges तुरंत रोकता है और access वर्तमान चक्र समाप्त होने तक जारी रहता है।',
  },
  'billing-upgrade-mid-cycle': {
    question: 'mid-cycle upgrade कैसे काम करता है?',
    answer:
      'हम आपके वर्तमान प्लान से शेष validity और unused quota के आधार पर pro-rated credits गणना करते हैं और नए प्लान की कीमत से घटाते हैं — आप केवल अंतर भुगतान करते हैं। बिना उपयोग किए CV unlocks नए प्लान में carry forward होते हैं (per-plan cap के अनुसार)। चालू job posts अपनी मूल validity पर जारी रहती हैं; नई posts upgraded plan की settings उपयोग करती हैं। Upgrade तुरंत active होते हैं; downgrade पर refund नहीं हैं।',
  },
  'billing-quote-enterprise': {
    question: 'CV Enterprise के लिए custom quote कैसे लें?',
    answer:
      'CV Enterprise card पर "Contact Sales" पर क्लिक करें या /billing/quote पर जाएँ। team size, expected CV unlock volume और कोई compliance आवश्यकताएँ (DPDP, custom MSA, on-prem deployment) भरें। हमारी sales टीम 1 कार्यदिवस के भीतर tailored प्रस्ताव के साथ उत्तर देती है। Custom plans में आम तौर पर custom search quota, multi-seat sharing, bulk CV download, dedicated CSM और SLA-backed dedicated support शामिल हैं।',
  },
  'billing-currency-fx': {
    question: 'क्या मैं INR के अलावा किसी अन्य मुद्रा में भुगतान कर सकता हूँ?',
    answer:
      'हाँ — international cards Razorpay की FX engine के माध्यम से auto-converted हैं। Page पर default INR pricing दिखती है; checkout पर visualisation के लिए दिखाई गई मुद्रा (USD / EUR / GBP / SGD / AED) बदल सकते हैं, लेकिन charge हमेशा INR में होता है और bank की standard FX दर लागू होती है। GST केवल भारतीय ग्राहकों पर लगता है; international invoices zero-GST हैं।',
  },
  'billing-failed-payment': {
    question: 'मेरा भुगतान विफल हो गया — आगे क्या होता है?',
    answer:
      'One-time plans के लिए, Billing → Orders → "Resume Payment" से तुरंत retry कर सकते हैं (link 24 घंटे मान्य)। Auto-renewed subscriptions के लिए, हम स्वतः 7 दिनों में 4 बार retry करते हैं; हर failed प्रयास के बाद retry link के साथ आपको ईमेल मिलता है। 4 failures के बाद subscription grace mode में जाती है (3 अधिक दिन access) और अंत में समाप्त। पुनः शुरू करने के लिए कभी भी payment method अपडेट करें।',
  },
  'billing-invoice-gstin': {
    question: 'क्या मैं input tax credit के लिए invoices पर अपनी कंपनी GSTIN जोड़ सकता हूँ?',
    answer:
      'हाँ — checkout पर "Get a GST invoice" चुनें और अपनी GSTIN, उसमें पंजीकृत legal name और registered address चुनें या जोड़ें (ये Billing → Payment Methods → Billing addresses में सेव रहते हैं)। तब invoice पर आपकी GSTIN होगी: Punjab के बाहर की GSTIN पर IGST, Punjab में CGST + SGST। Vendor Connect subscription के हर renewal invoice पर भी यही GSTIN होगी। पुरानी invoice के लिए Billing → Invoices में उसे खोलें और "Request a GST invoice" चुनें: हम उसे credit note से रद्द करके आपकी GSTIN के साथ नई invoice जारी करते हैं, आमतौर पर एक कार्यदिवस में। GST नियमों के अनुसार यह invoice के वित्त वर्ष के बाद के 30 नवंबर तक ही हो सकता है। मानक ITC नियम लागू होते हैं — पात्रता के लिए अपने CA से परामर्श करें।',
  },
  'about-hire-adda': {
    question: 'Hire Adda क्या है?',
    answer:
      'Hire Adda एक भारत-केंद्रित हायरिंग प्लेटफ़ॉर्म है जो नौकरी ढूँढ़ने वालों, नियोक्ताओं और recruitment वेंडरों को एक ही स्टैक पर लाता है। हम पारंपरिक job-posting को searchable CV database, हर जॉब और आवेदक पर match score, assisted hiring (हमारी टीम आपके लिए CV स्रोत करती है) और vendor मार्केटप्लेस के साथ जोड़ते हैं — सभी INR में, GST-अनुपालन और भारतीय हायरिंग बाज़ार के लिए बना।',
  },
  'regions-served': {
    question: 'Hire Adda कौन-कौन से क्षेत्र और शहर सेवा करता है?',
    answer:
      'Hire Adda सम्पूर्ण-भारत है — हर राज्य और केंद्र-शासित प्रदेश में जॉब्स और candidates listed हैं। हमारा सबसे मज़बूत कवरेज महानगरों (बेंगलुरु, मुंबई, दिल्ली-NCR, हैदराबाद, पुणे, चेन्नई, कोलकाता, अहमदाबाद) में है, टियर-2 और टियर-3 शहरों में volume तेज़ी से बढ़ रहा है। Remote और hybrid नौकरियाँ सीमाओं के पार चलती हैं, और हमारा matching engine अंग्रेज़ी सहित 5 क्षेत्रीय भाषाओं में queries समर्थन करता है।',
  },
  'safety-trust': {
    question: 'आप कैसे सुनिश्चित करते हैं कि नौकरियाँ और candidates असली हैं?',
    answer:
      'हर नियोक्ता पोस्ट करने से पहले कंपनी सत्यापन (GST + PAN + domain ईमेल प्रमाण) से गुज़रता है। जॉब posts content moderation से पास होती हैं जो scammy patterns ("apply करने के लिए भुगतान", "MLM", असंभव सैलरी) flag करती है। Candidate profiles ईमेल + मोबाइल OTP सत्यापन पाते हैं, और हम वैकल्पिक नियोक्ता / शिक्षा / अनुभव सत्यापन badges प्रदान करते हैं। संदिग्ध गतिविधि की समीक्षा हमारी Trust & Safety टीम 24 घंटे के भीतर करती है।',
  },
  'report-fraudulent': {
    question: 'मैं संदिग्ध या धोखाधड़ी वाली जॉब पोस्टिंग की रिपोर्ट कैसे करूँ?',
    answer:
      'यदि आप ऐसी जॉब listing देखते हैं जो धोखाधड़ी, भ्रामक या संदिग्ध लगती है, तो जॉब विवरण पेज पर "Report" बटन क्लिक करें। रिपोर्टिंग का कारण चुनें और कोई भी अतिरिक्त विवरण प्रदान करें। हमारी moderation टीम सभी रिपोर्ट 24-48 घंटों के भीतर समीक्षा करती है। तत्काल चिंताओं के लिए सीधे safety@hireadda.in पर भी रिपोर्ट भेज सकते हैं। पुष्ट scams पर तुरंत takedown और employer के लिए account suspension होता है।',
  },
  'platform-stats': {
    question: 'Hire Adda पर कितनी नौकरियाँ और कंपनियाँ हैं?',
    answer:
      'लाइव संख्याएँ homepage और /about पेज पर अपडेट होती हैं। Q2 2026 तक: 50,000+ candidates, 5,000+ verified नियोक्ता, 200+ शहरों में 12,000+ खुले रोल्स, और directory में 800+ recruitment vendors। साप्ताहिक एप्लिकेशन मात्रा उच्च लाखों में है। हम blog के माध्यम से तिमाही aggregate platform analytics साझा करते हैं।',
  },
  'email-change': {
    question: 'मैं अपना ईमेल पता कैसे बदलूँ?',
    answer:
      'Settings → Account → Email → "Change" खोलें। नया ईमेल और अपना वर्तमान पासवर्ड दर्ज करें। हम नए ईमेल पर एक verification link भेजते हैं — उस पर क्लिक करने से आपका account ईमेल बदल जाता है और पुराने ईमेल पर पुष्टि भेजी जाती है। पुराना ईमेल recovery channel के रूप में 7 दिनों तक काम करता रहता है। यदि आप पुराने ईमेल का access खो देते हैं, तो पहचान प्रमाण के साथ support@hireadda.in से संपर्क करें।',
  },
  'password-strength': {
    question: 'पासवर्ड की आवश्यकताएँ क्या हैं?',
    answer:
      'पासवर्ड कम से कम एक uppercase अक्षर, एक lowercase अक्षर, एक संख्या और एक विशेष character के साथ 8+ अक्षरों के होने चाहिए। हम 10,000 सबसे सामान्य breached पासवर्ड block करते हैं (HaveIBeenPwned की public list के विरुद्ध मेल खाते हैं)। registration form पर strength meter real time में entropy दिखाता है — "Strong" या "Very Strong" का लक्ष्य रखें। अधिकतम सुरक्षा के लिए, sign-up के बाद 2FA सक्षम करें और password-less login के लिए passkey रजिस्टर करने पर विचार करें।',
  },
  'multiple-accounts': {
    question: 'क्या मेरे अलग-अलग candidate और employer accounts हो सकते हैं?',
    answer:
      'हाँ — accounts role-locked हैं, इसलिए एक ईमेल एक role धारण कर सकता है। candidate और employer दोनों फ़ीचर्स का उपयोग करने के लिए, अलग ईमेल के साथ दूसरा account रजिस्टर करें। कई छोटे-व्यवसाय मालिक यह करते हैं: जॉब applications के लिए उनका व्यक्तिगत ईमेल + hiring के लिए कंपनी ईमेल। multi-seat employer plans (CV Enterprise) के साथ team-member invites भी काम करते हैं तो एक recruiter अपना personal candidate account खोए बिना आपकी कंपनी में शामिल हो सकता है।',
  },
  'export-data': {
    question: 'मैं अपना डेटा कैसे export करूँ?',
    answer:
      'Settings → Privacy → "Download My Data" पर जाएँ और "Request My Data" पर क्लिक करें। हम आपकी प्रोफ़ाइल, applications, संदेश, ऑर्डर और गतिविधि की एक ZIP फ़ाइल बनाते हैं: पढ़ने के लिए PDF, वही जानकारी डेटा (JSON) के रूप में, और आपकी अपनी फ़ाइलें। इसमें कुछ मिनट लगते हैं, और तैयार होने पर हम आपको ईमेल करते हैं। आप इसे साइन इन करके उसी पेज से 7 दिनों तक डाउनलोड कर सकते हैं; उसके बाद नई कॉपी माँग सकते हैं। DPDP Act के तहत आपको यह देखने का अधिकार है कि हम आपका कौन-सा व्यक्तिगत डेटा रखते हैं।',
  },
  'account-suspended': {
    question: 'मेरा account suspend किया गया था — मैं कैसे appeal करूँ?',
    answer:
      'Suspensions आम तौर पर बार-बार content violations, धोखाधड़ी गतिविधि, या chargebacks के कारण होते हैं। लॉगिन पेज कारण और "Submit an appeal" link दिखाएगा। अपील की समीक्षा 3-5 कार्यदिवसों के भीतर एक अलग moderator द्वारा की जाती है। यदि आपका account गलत तरीके से suspend हुआ है, तो आप पुनः बहाल हो जाएँगे और कोई भी consumed quota पुनर्स्थापित होगा। गंभीर उल्लंघन (नकली नौकरियाँ, scam ऑपरेशन) appeal के लिए पात्र नहीं हैं।',
  },
  'sign-in-mobile': {
    question: 'क्या मोबाइल नंबर से साइन इन किया जा सकता है?',
    answer:
      'हाँ। साइन-इन पेज पर ईमेल की जगह अपना मोबाइल नंबर दर्ज करें, फिर अपना पासवर्ड। यदि नंबर अभी verified नहीं है, तो साइन इन करते समय हम SMS से एक कोड भेजते हैं: उसे दर्ज करें और नंबर verified हो जाएगा। यदि आपने Two-Factor Authentication (2FA) चालू किया है, तो वह भी पहले की तरह ही काम करता है। भूले हुए पासवर्ड को भी आप अपने verified मोबाइल नंबर से रीसेट कर सकते हैं।',
  },
  'candidate-resume-templates': {
    question: 'Candidate Premium में कौन-से resume templates शामिल हैं?',
    answer:
      'Resume Builder में 15 templates हैं: Classic और Slate मुफ़्त हैं, और Premium बाकी 13 unlock करता है: Executive, Modern, Minimal, Tech, Horizon, Duo, Campus, Studio, Chronicle, Scholar, Metro, Vertex और Prestige। हर template आपके मौजूदा प्रोफ़ाइल डेटा से अपने-आप तैयार होता है — कोई re-typing नहीं — और live preview में आप अपना ही resume देखते हैं। Free में 8 colours, 3 font pairings और spacing, page size, लंबी profile का कितना हिस्सा छपे (एक page तक), page numbers, photo, contact details व sections पर control मिलता है; Premium में कोई भी colour, सभी font pairings, fine-tuned spacing, sidebar layouts, skill bars, अलग-अलग entries छिपाना, हर resume के लिए अपना title और summary, और 5 तक saved versions मिलते हैं। हर Premium template और option पहले preview में आज़मा सकते हैं; उनका PDF download करने के लिए Premium चाहिए।',
  },
  'candidate-saved-jobs': {
    question: 'Saved jobs कैसे काम करते हैं?',
    answer:
      'किसी भी जॉब पर bookmark आइकन क्लिक करके बाद के लिए सहेजें। Saved jobs Dashboard → Saved Jobs के तहत दिखाई देते हैं। सहेजना निजी है — नियोक्ता नहीं देख सकते कि किसने उनकी जॉब सहेजी। भरे या समाप्त हुए saved jobs auto-archive होते हैं लेकिन "अब applications स्वीकार नहीं कर रहे" note के साथ आपकी सूची में दिखाई देते रहते हैं। आप कितनी जॉब सहेज सकते हैं इसकी कोई सीमा नहीं है।',
  },
  'candidate-apply-without-account': {
    question: 'क्या मैं account बनाए बिना apply कर सकता हूँ?',
    answer:
      'नहीं — आवेदनों के लिए account आवश्यक है ताकि हम आपका application + resume विश्वसनीय रूप से नियोक्ता तक पहुँचा सकें, follow-ups का समर्थन कर सकें और आपको status track करने दे सकें। Account बनाना मुफ़्त है और ~60 सेकंड लगते हैं (ईमेल + पासवर्ड, या Google / LinkedIn के माध्यम से 1-click)। आपको रुचि वाले रोल्स के लिए, registering आपको जॉब सहेजने, समान रोल्स के लिए alerts सेट करने और भविष्य में एक click से apply करने देता है।',
  },
  'candidate-mock-interview': {
    question: 'क्या Hire Adda mock interviews प्रदान करता है?',
    answer:
      'नहीं, Hire Adda mock interviews नहीं कराता। अगर आप पहली नौकरी ढूँढ़ रहे हैं, तो Candidate Premium के Fresher toolkit में interview prep है: आपकी प्रोफ़ाइल से भरा "tell me about yourself" का draft, और HR round व आपके तरह के role के प्रश्न, हर एक के साथ कि वह क्यों पूछा जाता है और उसका जवाब कैसे दें। इसे अपने dashboard में Interview Prep से खोलें।',
  },
  'candidate-salary-research': {
    question: 'क्या मैं apply करने से पहले salaries research कर सकता हूँ?',
    answer:
      'हाँ — हर जॉब listing employer-disclosed salary range दिखाती है जब set हो। undisclosed रोल्स के लिए, listing अभी भी समान hires (role + location + experience) से प्राप्त अनुमानित range दिखाती है जब हमारे पास ≥10 data points हों। Dashboard → Salary Insights पर Salary Insights व्यापक market data देता है: role, शहर और अनुभव के वर्षों के अनुसार median + range, साथ ही आपकी वर्तमान/अपेक्षित CTC से तुलना यदि आपने इसे प्रोफ़ाइल पर भरा है।',
  },
  'candidate-fake-job-detection': {
    question: 'आप candidates को नकली नौकरियों से कैसे बचाते हैं?',
    answer:
      'तीन परतें: (1) पोस्ट करने से पहले हर नियोक्ता verify होता है (GST + PAN + domain ईमेल); (2) जॉब posts स्वचालित moderation से गुज़रती हैं जो scammy patterns ("apply के लिए pay", "registration fee", "investment opportunity") block करती है; (3) हर जॉब पर in-app Trust Score (0-5 stars) नियोक्ता के पिछले hires + verifications + report rate को factor करता है। 3 stars से नीचे की जॉब्स से बचें और upfront पैसे माँगने वाले किसी भी role को रिपोर्ट करें — Hire Adda कभी आपसे apply करने के लिए charge नहीं करेगा।',
  },
  'candidate-skill-test': {
    question: 'क्या Hire Adda पर skill assessments हैं?',
    answer:
      'हाँ — नियोक्ता jobs में skill assessments attach कर सकते हैं (multiple-choice, coding, video answers)। आप apply form पर assessment आवश्यकता देखते हैं और तब या बाद में (apply करने के 48 घंटों के भीतर) इसे ले सकते हैं। Scores आपको और नियोक्ता दोनों को दिखाई देते हैं। हम top in-demand कौशलों (JavaScript, Python, English communication, Excel) के लिए आपकी प्रोफ़ाइल पर self-administered skill tests भी समर्थन करते हैं — pass करने पर एक verified badge जुड़ता है जो recruiter visibility में सुधार करता है।',
  },
  'employer-edit-job': {
    question: 'पोस्ट करने के बाद मैं जॉब को कैसे edit करूँ?',
    answer:
      'Dashboard → My Jobs खोलें → जॉब पर click करें → "Edit"। आप वर्णन, आवश्यकताएँ, screening प्रश्न और salary range कभी भी अपडेट कर सकते हैं। Changes तेज़ moderation re-check (आम तौर पर एक घंटे से कम) के बाद लाइव होते हैं। पहली application प्राप्त होने के बाद critical fields (job title, type, work mode) edit नहीं किए जा सकते — इसके बजाय, application history clarity बनाए रखने के लिए role बंद करें और नया पोस्ट करें।',
  },
  'employer-close-job': {
    question: 'मैं जॉब listing को जल्दी कैसे बंद करूँ?',
    answer:
      'Dashboard → My Jobs → जॉब पर click करें → "Close listing"। एक कारण चुनें (Filled / Cancelled / Reposting) — आपके hiring analytics को प्रभावित करता है। बंद की गई jobs तुरंत नई applications स्वीकार करना बंद कर देती हैं और 5 मिनट के भीतर public search से गायब हो जाती हैं (ES reindex)। मौजूदा applications समीक्षा और outreach के लिए access योग्य रहती हैं। जॉब बंद करना आपकी शेष validity refund नहीं करता — यही कारण है कि cap per-listing है, per-day नहीं।',
  },
  'employer-bulk-cv-download': {
    question: 'Bulk CV download कैसे काम करता है?',
    answer:
      'Bulk download CV Enterprise का हिस्सा है। Find Candidates या अपने saved candidates में जिन लोगों को चाहिए उन्हें tick करें और दिखने वाले bar का उपयोग करें: "Export Resumes" 100 तक resumes एक ZIP में भेजता है, और "Export" 1,000 तक profiles एक spreadsheet (XLSX) में। दोनों background में तैयार होते हैं और आपको email पर एक download link के रूप में भेजे जाते हैं, जो 7 दिन तक काम करता है। Export करने में कोई CV unlock खर्च नहीं होता। लेकिन resume में contact details होती हैं, इसलिए resume export के हर candidate का पहले से unlocked होना, आपकी किसी open job पर apply किया होना, या Assisted Hiring से आपके पास आया होना ज़रूरी है; उसी bar पर "Unlock" बाकी लोगों को unlock करता है, हर एक के लिए आपके plan से 1 CV unlock। Spreadsheet में जिन लोगों को आपने unlock नहीं किया, उनके email और phone की जगह "Locked" दिखता है। जिन candidates का resume file पर नहीं है, वे ZIP में शामिल नहीं होते, और email में बताया जाता है कि कितने छूटे। हर export audit के लिए logged है।',
  },
  'employer-application-export': {
    question: 'क्या मैं अपनी applications को Excel / CSV में export कर सकता हूँ?',
    answer:
      'हाँ — Dashboard → Applications → अपने scope पर Filter करें (job, status, date range के अनुसार) → "Export as CSV"। Export में candidate name, contact (केवल unlocked candidates के लिए), application status, applied-on date, screening answers और shortlist notes शामिल हैं। PII मास्क की गई है जब तक contact unlock नहीं किया गया हो। quota abuse रोकने के लिए exports प्रति दिन 5 तक सीमित हैं।',
  },
  'employer-team-roles': {
    question: 'Team roles के पास क्या permissions हैं?',
    answer:
      'तीन roles: OWNER (पूर्ण access — billing + ownership transferring सहित), ADMIN (jobs, applications, team invites manage करें, लेकिन billing बदल नहीं सकते या company account बंद नहीं कर सकते), RECRUITER (CVs search करें, applicants shortlist करें, company account के लिए jobs पोस्ट करें, लेकिन team members invite नहीं कर सकते)। सभी roles कंपनी का CV-unlock + search-result quota pool साझा करते हैं। Team & roles Dashboard → Team से प्रबंधित होते हैं।',
  },
  'employer-vendor-find': {
    question: 'मैं recruitment partner / vendor कैसे ढूँढूँ?',
    answer:
      '/vendors (public directory) पर जाएँ और specialisation, location, industry, team size और verification status से filter करें। पूर्ण profile + पिछली placements के लिए किसी भी vendor पर click करें। role विवरण साझा करने के लिए "Send hiring requirement" का उपयोग करें — vendor को यह उनके lead inbox में दिखाई देता है और आम तौर पर 24 घंटों के भीतर आपसे संपर्क करते हैं। requirement साझा करना मुफ़्त है; आप केवल तब pay करते हैं जब vendor के साथ सीधे contract sign करते हैं (कोई platform fee नहीं)।',
  },
  'employer-vendor-marketplace': {
    question: 'क्या recruitment agencies मेरी company से संपर्क कर सकती हैं?',
    answer:
      'हाँ, जब तक आप इसे बंद नहीं करते। Vendor Connect पर recruitment agencies अपने employer marketplace में आपकी company देख सकती हैं, जिसमें आपकी company का नाम, logo, industry, location, size, website, एक छोटा परिचय और आपकी open jobs दिखती हैं। आपका contact person, email और phone तब तक छिपा रहता है जब तक कोई agency आपकी company पर एक employer connect खर्च नहीं करती, और ऐसा केवल verified company और vendor profile वाली agencies ही कर सकती हैं। हर बार ऐसा होने पर आपको agency की profile के link के साथ सूचना मिलती है। Marketplace छोड़ने के लिए Company Profile → Contact खोलें और "Let recruitment vendors find and contact your company" बंद करें।',
  },
  'employer-multi-location': {
    question: 'क्या मैं multiple locations में जॉब पोस्ट कर सकता हूँ?',
    answer:
      'हाँ, केवल paid plans पर — Free plan प्रति जॉब 1 location पर capped है। Standard, Premium और CV Enterprise एक ही listing पर अतिरिक्त locations की अनुमति देते हैं (कोई per-location cap नहीं), तो बेंगलुरु, मुंबई और पुणे में offices वाला single role 3 अलग posts की आवश्यकता के बिना तीनों शहर searches में दिखाई देता है। Location-specific applicants flagged हैं तो आप जानते हैं कि वे किस office के लिए apply कर रहे हैं। post-job form पर "Job locations" के तहत additional locations जोड़ें।',
  },
  'vendor-onboarding': {
    question: 'Vendor onboarding प्रक्रिया कैसी दिखती है?',
    answer:
      'नियोक्ता (employer) के रूप में register करें (या अपने मौजूदा employer account में sign in करें) → /employer/verification पर अपनी company verify करें (आम तौर पर 2 दिनों में निर्णय) → employer pricing पेज से Vendor Connect (₹499 हर 15 दिन) subscribe करें → /employer/vendor/profile पर vendor profile पूरा करें (specialisations, service locations, industries, team size)। Vendor profile public रूप से listed होती है, इसलिए केवल verified companies ही इसे बना सकती हैं, और employers से connect करने के लिए दोनों चाहिए। Profile live होने के बाद आप public /vendors directory में दिखाई देते हैं, /employer/vendor/leads पर routed leads मिलना शुरू होते हैं, और /employer/vendor/employers पर marketplace से employers से connect कर सकते हैं। Subscription cancel किए बिना आप /employer/vendor से कभी भी अपनी listing pause कर सकते हैं।',
  },
  'vendor-multiple-clients': {
    question: 'क्या मैं multiple client companies की सेवा कर सकता हूँ?',
    answer:
      'हाँ — Vendor Connect कोई exclusivity restrictions नहीं रखता। (अनुमति के साथ) अपने public profile में जितनी चाहें client companies सूचीबद्ध करें; जितना अधिक showcase कर सकते हैं, directory searches में आपका trust signal उतना अधिक है। हम जो leads आपको route करते हैं वे भी exclusive नहीं हैं — एक ही role के लिए कई vendors से contact किया जा सकता है, और कंपनी चुनती है कि किसके साथ engage करना है।',
  },
  'vendor-share-candidates': {
    question: 'क्या मुझे अपने candidates के contact details Hire Adda के साथ साझा करना है?',
    answer:
      'नहीं — Vendor Connect lead-gen + listing service है, candidate-data marketplace नहीं। आपका candidate database आपका रहता है। एक बार जब कोई कंपनी आपको lead भेजती है, तो आप उन्हें off-platform (ईमेल, फ़ोन, अपने CRM) से contact करते हैं और अपने pool से candidates place करते हैं। Hire Adda हमारे माध्यम से किए गए सफल hires से placement fee या commission नहीं लेता।',
  },
  'vendor-rating': {
    question: 'क्या vendors को clients द्वारा rated किया जाता है?',
    answer:
      'हाँ — एक lead के समाप्त होने के बाद (hire सफल, role रद्द, या 90 दिन बीत गए), कंपनी निजी 1-5 rating + वैकल्पिक लिखित feedback छोड़ सकती है। आपकी average rating + total reviews 5+ ratings होने के बाद आपके public profile पर दिखाई देती हैं (noisy single-review averages से बचने के लिए)। 3-स्टार से नीचे की ratings आपको एक निजी स्पष्टीकरण देती हैं; आप support के माध्यम से तथ्यात्मक रूप से गलत reviews पर dispute कर सकते हैं।',
  },
  'billing-promo-coupon': {
    question: 'मैं promo / coupon code कैसे apply करूँ?',
    answer:
      'Checkout पेज पर, "Have a coupon code?" क्लिक करें और code दर्ज करें। हम इसे plan और आपके account के विरुद्ध validate करते हैं (कुछ codes केवल पहली-बार या audience-specific हैं) और payment से पहले discounted total दिखाते हैं। Referrals या partner offers से codes उनके link पर click करते समय auto-apply होते हैं। आप coupon को carry-forward credits के साथ stack कर सकते हैं लेकिन दूसरे coupon के साथ नहीं।',
  },
  'billing-tax-invoice-download': {
    question: 'मैं tax invoice कैसे download करूँ?',
    answer:
      'Billing → Invoices खोलें → किसी भी invoice पर click करें → "Download PDF"। Invoices GST-compliant हैं, HSN code 998314 शामिल हैं, आपका billing address (और GSTIN यदि जोड़ा गया है), और आपके records के लिए एक unique invoice number। वही invoice payment के समय auto-emailed भी होता है। PDFs digitally signed हैं तो वे tamper-evident हैं और accounting के प्रमाण के रूप में स्वीकार्य हैं।',
  },
  'billing-payment-history': {
    question: 'मैं अपना payment इतिहास कहाँ देख सकता हूँ?',
    answer:
      'Billing → Orders timestamp, amount, plan, payment method और invoice + ledger entry के link के साथ हर transaction (paid / failed / refunded) दिखाता है। आप status, date range, या plan द्वारा filter कर सकते हैं। Refunds अलग negative-amount entries के रूप में दिखाई देते हैं जो मूल order से वापस linked हैं। Accounting reconciliation के लिए उसी पेज से पूरा इतिहास CSV में export करें।',
  },
  'billing-receipt-vs-invoice': {
    question: 'Receipt और tax invoice में क्या अंतर है?',
    answer:
      'Receipt पुष्टि करता है कि payment प्राप्त हो गया (Razorpay द्वारा सफलता पर तुरंत जारी)। Tax invoice tax उद्देश्यों के लिए बिक्री दिखाने वाला GST-compliant document है — input tax credit claims और accounting के लिए आवश्यक। Hire Adda हर paid order के लिए दोनों generate करता है: receipt Razorpay confirmation ईमेल में है, tax invoice server-side जनरेट होता है और कुछ ही मिनटों में emailed होता है + हमेशा Billing → Invoices में उपलब्ध।',
  },
  'billing-checkout-time': {
    question: 'Checkout कभी-कभी इतना समय क्यों लेता है?',
    answer:
      'Checkout एक Razorpay order बनाता है, आपके account history के विरुद्ध fraud check चलाता है (नए accounts अतिरिक्त scrutiny पाते हैं), और entitlement quota reserve करता है — आम तौर पर <2 सेकंड। यदि अधिक समय लगता है, तो bank या UPI app redirect पर slow हो सकता है। यदि checkout >30 सेकंड के लिए stuck है, page refresh करें (आपका order preserved है) और Billing → Orders से "Resume payment" क्लिक करें। बार-बार failures एक bank flag का संकेत दे सकती हैं — एक अलग payment method आज़माएँ या अपने bank से contact करें।',
  },
};

export const FAQS_HI: FaqEntry[] = FAQS_EN.map((entry) => {
  const t = HI_TRANSLATIONS[entry.id];
  return t ? { ...entry, question: t.question, answer: t.answer } : entry; // Fall back to English if a translation is missing.
});
