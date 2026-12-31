// Run with node scripts/listening.mjs. The input is the same text and answer
// data used by .work/typeset.py to produce the user's listening booklet.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const input = new URL("../.work/questions.json", import.meta.url);
const { out } = JSON.parse(readFileSync(input, "utf8"));
const bank = [];

const clean = (s) => s.normalize("NFC").replaceAll("\u200b", "")
  .trim().replace(/\s+/g, " ").replace(/ +([,.!?])/g, "$1");

function item(section, n, kind, title, note, body) {
  assert(title && body.audio && body.answers.length, `${section} ${n}`);
  bank.push({
    id: `${section.toLowerCase()}-${n}`,
    kind,
    title,
    source: [`Listening PDF · ${section} ${n}`, note].filter(Boolean).join(" · "),
    ...body,
  });
}

// The printed booklet repeats some prompts. Keep both numbers on one item.
function addUnique(section, render) {
  const seen = new Map();
  for (const row of Object.values(out[section])) {
    const key = JSON.stringify([row.q, row.keys ?? row.answer]);
    const earlier = seen.get(key);
    if (earlier) {
      const prefix = `Listening PDF · ${section} `;
      earlier.source = earlier.source.replace(prefix + earlier.id.split("-")[1], "$& & " + row.n);
    } else {
      render(row);
      seen.set(key, bank.at(-1));
    }
  }
}

const dictationTitles = [
  "A morning commute", "Early food storage", "City life", "Changing perspectives",
  "Kitchen hygiene", "In the classroom", "Finding your way", "A polite request",
  "At the garage", "Migration", "New habits", "Workplace skills", "Photography",
  "Career prospects", "Back to school", "Negotiations", "Campus dining", "Pricing",
  "In the kitchen", "At the airport", "Online access", "Preserving food",
  "International commerce", "Giving directions", "Academic writing", "At home",
  "Fields of science", "On campus", "Travel trends", "Left luggage",
  "Scheduling a visit", "Business results", "At the office", "A change of venue",
  "New technology", "A business discussion", "Changing enrolment", "Planning ahead",
  "In the library", "A seasonal surprise", "A change of address", "New technology",
  "A pricing decision", "Flexible learning", "A change of address", "Preserving food",
  "In the kitchen", "Giving directions", "Office arrangements", "Seasons past",
  "The new term", "Storage", "Storage", "A sales discussion",
];

// Correct clear transcription errors before these lines are spoken and graded.
const dictationEdits = {
  5: "Before preparing any food, be sure to wash your hands well.",
  17: "The university's canteen is open for dinner as well.",
  24: "The restrooms are past the entrance and to the right.",
  37: "The falling birth rate means the number of students drops.",
};
addUnique("WFD", ({ n, answer }) => {
  const audio = dictationEdits[n] ?? clean(answer);
  item("WFD", n, "dictation", dictationTitles[n - 1],
    dictationEdits[n] && "Edited for clarity", { audio, answers: [audio] });
});

const blankTitles = [
  "A historic property", "Campus life", "Championship preparation", "Village festivals",
  "A sports drink", "Life in the community", "A science lesson", "Personal growth",
  "A new semester", "Underwater exploration", "Work and leisure", "School life",
  "Workplace safety", "Getting to school", "A business idea", "Everyday choices",
  "Balancing commitments", "Criminal justice", "Ice cores", "Exercise habits",
  "Reading for pleasure", "The joys of gardening", "New places", "Social order",
  "Staying focused", "Waiting for news", "A new prototype", "Clues to past climates",
  "A changing landscape", "Street art", "An early learner", "Global connections",
  "A turning point", "Students and sustainability", "Behind the story", "A life in science",
  "Leadership", "The hiring process", "Overcoming obstacles", "Shared goals",
  "A smoother commute", "Workplace values", "Measuring success", "Learning new skills",
  "Food science", "Limited resources", "Regional differences", "An upcoming workshop",
  "Concentration", "Urban art", "A modern restaurant", "Finding the cause",
  "Life after illness", "Creative inspiration", "Food choices", "Staying on topic",
  "Environmental action", "Lasting literary influence", "Library searches", "Life on Mars",
  "Workplace tension", "Reporting the news", "Reporting the news", "Trying new things",
  "Child nutrition", "Career growth", "Reaching goals", "A parent’s perspective",
  "Clean energy", "Marie Curie", "A student survey", "The art of Lowry",
  "Changing seas", "The Industrial Revolution", "Tomorrow’s cars", "Human behaviour",
  "Shakespeare’s life", "Empty hives", "Australia’s water supply", "Demonstrations in Sudan",
  "Correcting vision", "Food advertising", "Local growers", "The javelin competition",
  "An art competition", "Coffee and language", "Interview methods", "Careers in science",
  "Inside the British Library",
];

// Preserve the book's blank keys while repairing transcription around them.
const passageEdits = {
  10: [["beneath its waves", "beneath their waves"]],
  16: [["What truly ____ most is", "The things that truly ____ most include"]],
  18: [["``", '"'], ["`", "'"]],
  27: [["powered it ____", "powered it — ____"]],
  39: [["The ____ of our determination", "The ____ of our surroundings"], ["in different ____", "in different ____ of a textbook"]],
  43: [["reaching the ____ of success", "moving up from the ground ____"]],
  47: [["Much like a diverse ____", "Much like a person’s ____"]],
  56: [["certain details ____", "the importance of certain details ____"]],
  58: [["It is ____ that a single book can have", "A single book ____ has"], ["often ____ a profound influence on literature", "often ____ a long shadow over literature"]],
  72: [["Pend Lebury", "Pendlebury"], ["____ man.", "____ men."]],
  74: [["became in England individuals", "became a matter of individual ownership in England"]],
  76: [["level in ____ or a group of people", "level in a ____ within a group of people"]],
  82: [["A study ____ that excessive sugar intake can lead to health issues like obesity.", "A study found that some participants had been ____ with diet-related health issues."]],
  85: [["____ state", "____ life"], ["a based profession competition", "a competition for practising artists"]],
  87: [
    ["face to face interviews as the main sort of part of interviewing the window", "face-to-face interviews as our main interview method"],
    ["going to use an email and why they work, why they don't necessarily work, and what are the ____ and some of the things that we need to be understanding, you know when we are completing such interpreters", "email interviews, why they work, why they sometimes fail, and the ____ we face when conducting them"],
    ["the foreign one", "the first point"],
  ],
  88: [["I think its", "I think it’s"]],
  89: [
    ["standing in the main", "standing on the main"],
    ["British Library situated in the Euston road next to some pipe crustacean press, in the foyer to the left of the ____ desk. It was", "In the foyer, to the left of the ____ desk, there is"],
    ["Follow this up towards the gallery at the top of the ____ pause and look to your left for attention.", "Follow this up towards the gallery. At the top of the ____, pause and look to your left at the portrait."],
    ["It is the covenant we have a great depth and the survival of many English manuscripts.", "We owe him a great debt for the survival of many English manuscripts."],
  ],
};
addUnique("FIB", ({ n, q, keys }) => {
  let passage = clean(q).replace(/____(?=[a-z])/gi, "____ ");
  for (const [before, after] of passageEdits[n] ?? []) {
    assert(passage.includes(before), `FIB ${n} edit: ${before}`);
    passage = passage.replaceAll(before, after);
  }
  passage = passage.replaceAll("____", "___");
  let index = 0;
  const audio = passage.replaceAll("___", () => keys[index++]);
  assert.equal(index, keys.length);
  item("FIB", n, "blanks", blankTitles[n - 1], passageEdits[n] && "Edited for clarity",
    { audio, passage, answers: keys });
});

// The PDF names the incorrect words without an audio transcript. For practice,
// supply exactly one spoken alternative per key, in the same order as the PDF.
const substitutions = [
  ["Tiny robots", "providing researchers hoping naturally"],
  ["DNA amplification", "many biological rapid spreading"],
  ["Faster testing", "sample function journal infection"],
  ["Cellular energy", "generate running managed potentially"],
  ["The art market", "priorities franchise house presence"],
  ["Scientific discovery", "complicated extraordinary wonder surprise understanding"],
  ["Island tourism", "beaches seasonal surge benefits"],
  ["Rail connections", "freight centres province chains"],
  ["Urban greenery", "roofs consumption changes standard"],
  ["Technology in Calgary", "startups diversify partnering talent"],
  ["Cycling in Vancouver", "sustainable improve stations emissions"],
  ["Climate research", "drainage essential spring outreach change"],
  ["Montreal transit", "reliability covered deployment standard"],
  ["Coastal planning", "erosion communities conservation sustainability preserve"],
  ["Dene traditions", "program workshops strengthen essential trauma"],
  ["Urban farming", "initiative produce among new addresses"],
  ["Rural internet", "extending divide fibre"],
  ["Offshore wind", "installing production significantly beneficial economic"],
  ["Northern wildlife", "vulnerable biodiversity vital opening goals"],
  ["The changing universe", "assumed stable space these observations"],
  ["Light and probability", "shop moving select reflected dice"],
  ["A professor’s calling", "profession reduce goal mission"],
  ["Predicting snow", "arrival winter often relatively temperature"],
];
for (const { n, q, keys } of Object.values(out.HIW)) {
  const [title, alternatives] = substitutions[n - 1];
  const spoken = alternatives.split(" ");
  assert.equal(keys.length, spoken.length);
  const passage = clean(q);
  const words = passage.split(" ");
  const answers = [];
  let cursor = 0;
  for (const [i, key] of keys.entries()) {
    // HIW 12 and 14 contain repeated words. Only matches following the
    // preceding key count, consistent with the highlighting in the PDF.
    const match = new RegExp(`\\b${key}\\b`, "i");
    const index = words.findIndex((word, j) => j >= cursor && match.test(word));
    assert(index >= 0, `Missing HIW ${n} word: ${key}`);
    answers.push(String(index));
    words[index] = words[index].replace(match, spoken[i]);
    cursor = index + 1;
  }
  const explanation = keys.map((word, i) => `“${word}” → “${spoken[i]}”`).join(" · ");
  item("HIW", n, "highlight", title, "Adapted audio",
    { audio: words.join(" "), passage, answers, explanation });
}

// Choice questions only have printed prompts, options and keys. These short
// original practice scripts supply context for the existing correct options.
const MCSA = [
  [
    "An art lesson",
    "Dip just the tip of the pen into the ink. Start by tracing the outline of the chair. Now draw a series of fine, parallel lines under the seat. Move those lines closer together wherever you want a deeper shadow.",
    "The speaker gives step-by-step instructions for using a pen and ink to draw a chair.",
  ],
  [
    "An interview",
    "The interviewer asked whether climate change was caused by humans. The listener replied, I agree to some extent. Our activities play a part, although I would hesitate to say how much of the change is down to us.",
    "The phrase “to some extent” expresses partial agreement.",
  ],
  [
    "An evening forecast",
    "I thought spring was here, but the forecast says the temperature will drop below zero tonight. Before I go to bed, I’ll take some old sheets outside and cover the tender plants along the garden wall.",
    "The sheets will shield the tender plants from overnight frost.",
  ],
  [
    "Marine life",
    "When one shark swims towards another, look closely at its posture. A lowered fin or a stiff, arched back may serve as a warning. These movements give other sharks information, even in the absence of sound.",
    "The talk describes how sharks use body movements to send signals.",
  ],
  [
    "University education",
    "Our graduates often surprise us. An engineering student may become a manager, and a history student may end up in software. That is why we teach people to solve unfamiliar problems and communicate well throughout their careers.",
    "The examples show students moving into careers outside their original degree subjects.",
  ],
  [
    "A career profile",
    "Luis Authur was fascinated by the relationship between employment and prices. In his work as an economist, he spent years studying what happens to household spending when wages rise.",
    "The speaker explicitly identifies his occupation before describing his research.",
  ],
  [
    "Learning beyond graduation",
    "A degree can last its owner forty years or more. During that time an entire industry might disappear. Graduates frequently find their way into new fields, so a university education should equip them to keep learning.",
    "A change of field can make adaptable skills useful long after graduation.",
  ],
  [
    "A garden plan",
    "Lavender needs far less water than lettuce. If you grow them side by side, you’re likely to overwater one of them. Put thirsty crops in one bed and drought-tolerant varieties in another, then water each bed separately.",
    "Separate beds let gardeners water each group according to its needs.",
  ],
  [
    "Starting a new role",
    "On your first morning you’ll have a lot of information to take in. Pay close attention when your manager describes your duties and when your teammates explain how things work. It helps to keep a notebook handy.",
    "Both the manager and the other team members have important information to share.",
  ],
  [
    "Improving a presentation",
    "Watching a recording of yourself can be uncomfortable. But if you spot a habit, perhaps saying ‘um’ every few seconds, you can practise pausing instead. Choose one problem, work on it, and see whether it happens less often next time.",
    "The speaker recommends identifying and correcting specific habits. Recording alone will not resolve them.",
  ],
  [
    "A day of errands",
    "I found a parking space right beside the licensing office. Three hours later I finally reached the counter. They needed another proof of residence, so I went home with my old address still on my licence. What a frustrating day!",
    "After a long wait, the woman still lacked a document required to change her address.",
  ],
  [
    "Housing policy",
    "In the UK, builders can spend years waiting for permission to put homes on land already set aside for housing. I think we could ease the shortage by removing unnecessary planning restrictions on developers.",
    "Removing unnecessary planning restrictions would give home builders more freedom.",
  ],
  [
    "Letters of gratitude",
    "The writers worried that a personal thank-you letter might embarrass the person receiving it. In fact, most recipients described two reactions. Finding a handwritten note made them happy, and being thanked for their efforts encouraged them to carry on.",
    "Recipients reported both happiness and encouragement. The writers were the ones concerned about embarrassment.",
  ],
  [
    "Greeting cards",
    "A text takes seconds to send. A card takes a trip to the shop, a little thought, and time to write a message by hand. When a friend opens that envelope, the effort itself can make them feel valued and brighten their day.",
    "The speaker focuses on the emotional value of the time spent writing a card.",
  ],
  [
    "A personal reflection",
    "Whenever I hear the splash of a paddle, I’m eight years old again, sitting in my father’s canoe. I remember the cold lake on summer mornings and the stream where my sister and I used to float paper boats.",
    "The canoe, lake and stream all feature in the speaker’s childhood memories.",
  ],
  [
    "Speaking to a group",
    "Feeling nervous before a talk is quite normal. Take a slow breath before your opening line. Then look around the room, vary your pace, and pause after each important point so the audience has time to absorb it.",
    "Breathing helps manage nerves, while eye contact, pacing and pauses improve delivery.",
  ],
  [
    "Planning outdoor spaces",
    "When we redesigned the garden, we replaced half the lawn with gravel paths. We also planted flowers that needed frequent watering together, away from the hardier shrubs. Our summer water use fell considerably.",
    "The speaker describes two water-saving changes, reducing the lawn and grouping plants by water needs.",
  ],
  [
    "A neighbour’s routine",
    "I saw him out in the garden just before sunset, wrapping the young trees and moving the pots under cover. He’d heard there would be frost overnight and wanted to keep the new leaves from freezing.",
    "Wrapping trees and sheltering pots are precautions against frost.",
  ],
];

const MCMA = [
  [
    "Personal finance",
    "Most of the people I meet at the bank are borrowing for one of two milestones. Some are buying their first house and need a mortgage. Others have been accepted into college and need help covering tuition fees.",
    "A mortgage finances a home purchase, while tuition fees are an education expense.",
  ],
  [
    "A vision of peace",
    "Lasting peace needs a stable economy in which people can build a better future. Growth alone won’t do it, though. Countries must work together and be willing to invent new ways of resolving old disputes.",
    "The speaker connects economic stability with cooperation and imaginative solutions.",
  ],
  [
    "A leader’s speech",
    "In her closing remarks the leader spoke of two foundations for peace. The first was steady economic growth that families could rely on. The second was the willingness of nations to cooperate through patient diplomatic negotiations.",
    "The leader names a stable, growing economy and cooperation through diplomacy.",
  ],
  [
    "Restaurant training",
    "For your first shift, focus on two things. Learn the number of every table so orders reach the right guests. Then study what goes into each dish so you can answer questions about ingredients. You can look up prices and drinks later.",
    "The two priorities are table numbers and ingredients. Other menu details can wait.",
  ],
  [
    "Making friends",
    "A shared love of music or hiking can be the start of a friendship. But some of my closest friends see the world quite differently from me, and I’ve come to value those differences just as much as the things we share.",
    "Shared interests can start a friendship, and differences can make it more meaningful.",
  ],
  [
    "Culinary training",
    "The course packs intensive kitchen practice into just twelve weeks. Another reason applicants choose the school is its record of helping graduates find work. Most have an offer from a restaurant by the time they finish.",
    "Twelve weeks is a short course, and most students secure a job offer before finishing.",
  ],
  [
    "A local club",
    "Our cycling club works with the council to make roads safer for riders. Every Friday we email members a newsletter with updates on new bike lanes and hazards to watch for. Members arrange their own rides.",
    "The club advocates for safer cycling and sends a newsletter every Friday.",
  ],
  [
    "Working through college",
    "Students often find that local employers understand homework comes first and adjust shifts around assignment deadlines. Holding down a part-time job also teaches students to juggle several commitments at once.",
    "Employers accommodate homework, and students learn to manage competing responsibilities.",
  ],
  [
    "Business growth",
    "The firm’s success came down to two changes. Its owners put more capital into the business, which paid for modern equipment. The design and sales teams also began sharing information daily and solving problems together.",
    "More capital means greater investment. Daily information sharing improved teamwork.",
  ],
  [
    "A developmental study",
    "If you compare brain scans taken at different ages, you can see changes in overall size as the brain develops. Look more closely and you’ll notice that individual regions mature on different schedules, even beyond childhood.",
    "The speaker links development to changes in size and different rates of maturation across regions.",
  ],
  [
    "A marine researcher",
    "She studies the way sharks behave around one another below the surface. To observe them at close range without disturbing the group, her team is also developing a small underwater vehicle that can approach them quietly.",
    "The study covers shark interactions and a vehicle for observing them up close.",
  ],
  [
    "An afternoon in the garden",
    "Before it gets dark, I’ll pick a few tomatoes and carrots for tomorrow’s lunch. Then I’ll spread a cover over the rest of the vegetable patch because the temperature is going to drop sharply tonight.",
    "The speaker plans to harvest vegetables for a meal and shield the remaining crop from the cold.",
  ],
  [
    "Building more homes",
    "Britain urgently needs more homes. Developers tell us that overlapping building restrictions delay even simple projects. My proposal is to simplify those rules and let companies move ahead more easily.",
    "The speaker favours fewer restrictions on companies that build homes.",
  ],
  [
    "Where we live",
    "A busy city may look less green than the countryside, yet its shops, schools and services are clustered close together. A good bus or rail network also allows many residents to leave their cars at home. Both features reduce the impact of daily life.",
    "The speaker points to concentrated services and reduced car use in cities.",
  ],
  [
    "The changing job market",
    "As businesses adopt new software, they need more people who know how to operate specific tools. The shift has also opened up entry-level positions in technical support, giving more young people a chance at their first job.",
    "New software creates demand for specific skills and entry-level opportunities.",
  ],
  [
    "Looking ahead at work",
    "Artificial intelligence will change many tasks we do today, but work itself will continue. New roles are already appearing, especially in creative fields where people design experiences or develop original stories using these tools.",
    "The speaker expects work to change and new creative roles to emerge.",
  ],
  [
    "A student’s perspective",
    "My part-time position taught me to plan my shifts and study sessions so neither suffered. By the time I graduated, I could also show employers that I’d handled real customers and solved problems in a workplace.",
    "The student learned to balance study and work while gaining practical experience before graduation.",
  ],
  [
    "Stages of sleep",
    "You can lie still with your eyes closed while your mind is racing. Even in light sleep the brain remains active. It’s during deep sleep that we get much of the recovery our bodies and minds need.",
    "Closed eyes alone do not mean the brain is resting. Deep sleep supports recovery.",
  ],
  [
    "Household energy bills",
    "To calculate your bill we multiply the units shown on your meter by the price per unit, then add a fixed daily charge. At the end of each quarter we compare this total with your payments and settle any difference.",
    "The speaker describes the billing formula and the quarterly settlement date.",
  ],
  [
    "Applying for a position",
    "Present your achievements with professional confidence. Show exactly how your skills meet the employer’s needs, using a concrete example. When it comes to negotiating pay, choose the right moment, usually after an offer has been made.",
    "The advice covers promoting yourself, explaining your suitability and timing salary discussions.",
  ],
  [
    "Preparing for an interview",
    "Before your interview, think about the abilities the company needs and how your own skills match them. Also decide where you want your career to go over the next few years. Be ready to explain both clearly.",
    "The two preparation tasks concern your fit for the role and your future career direction.",
  ],
  [
    "Office clothing",
    "We relaxed our dress code because people told us they felt more comfortable working in everyday clothes. We also hoped that giving staff more choice would improve morale and motivate them at work.",
    "The company wanted a more comfortable workplace and more motivated employees.",
  ],
];

// Leave the final word or phrase unspoken.
const SMW = [
  [
    "In the lecture hall",
    "The slides already contain all the dates, so there’s no need to copy those. As I explain each event, listen for the main arguments and jot them down in your own words. In other words, take brief",
    "“Take brief notes” means to record important points in a few words.",
  ],
  [
    "A piano lesson",
    "The rhythm of the piece sounds fine, but a few of the pitches are wrong. Try playing the melody slowly, one key at a time, until you’re hitting all the right",
    "The speaker is discussing musical pitches played on a keyboard.",
  ],
  [
    "Checking a result",
    "The first experiment suggested a new explanation, but the researchers wanted independent confirmation. When two other teams repeated the study and obtained the same result, the original finding was",
    "Independent confirmation validates a finding.",
  ],
  [
    "Public service",
    "A public library gives everyone in the community access to books and information. Its purpose goes beyond any individual’s interests. We say that it serves the common",
    "“The common good” means the welfare of the community as a whole.",
  ],
  [
    "A demanding schedule",
    "Caregivers spend much of the day looking after other people. When they finally have an hour free, they sometimes forget that they also need to take care of",
    "The phrase refers back to the caregivers, so it needs the reflexive pronoun.",
  ],
  [
    "A council meeting",
    "The council is gathering opinions on bus schedules, subway fares and the proposed light rail line. All three questions are part of a wider review of",
    "Buses, subways and light rail are all forms of urban transport.",
  ],
  [
    "Buying fruit",
    "These pears are still hard and green. Leave them on the kitchen counter for a few days until they feel slightly soft. Like many fruits picked early, they",
    "The speaker explains how to let the fruit ripen before eating it.",
  ],
  [
    "Two organisations",
    "The museum will provide exhibition space and the college will contribute student artwork. Both organisations will share the costs and the decisions. They have agreed to form a long-term",
    "An ongoing arrangement with shared costs and decisions is a partnership.",
  ],
  [
    "Schools and training",
    "We have already hired enough new teachers for the coming year. Now we have to give them the classroom skills and mentoring they need to teach effectively. The real challenge is",
    "The new teachers have been hired and now need to develop teaching skills.",
  ],
  [
    "A diary entry",
    "I’ve spent the whole week learning my new duties, meeting the team and getting used to my desk. If I had to give this diary entry a title, I would call it",
    "New duties, a new team and a new desk all point to starting a job.",
  ],
  [
    "Life abroad",
    "When you move abroad you may have to get used to different ways of greeting people, sharing meals and celebrating holidays. These customs all form part of the local",
    "Shared customs and traditions are part of a community’s culture.",
  ],
  [
    "An exhibition",
    "Each room in this museum tells the story of a different century, from the earliest settlements to the present day. Together they take visitors on a journey through",
    "The exhibition follows events across centuries, tracing the past.",
  ],
  [
    "Running late",
    "Even on a sunny day, getting across town takes over an hour. Cars barely move at rush hour and every side street is jammed. The one thing I really dislike is the",
    "The speaker is complaining about crowded roads and slow journeys.",
  ],
  [
    "The end of a lease",
    "We’ve already returned the keys and taken our furniture to the new apartment. The landlord wanted the old place empty by Friday, so we had only three days to",
    "Returning keys and removing furniture are part of leaving a property.",
  ],
  [
    "A new employment policy",
    "When the factory cuts shifts, many employees struggle to pay their bills. The proposed plan would replace some of that lost income while they look for more hours. Its main aim is to",
    "Replacing lost income protects employees when work is reduced.",
  ],
  [
    "Life in the desert",
    "In the desert, many animals spend the hottest hours underground and come out at night to feed. Avoiding the heat helps them conserve water, which is essential for their",
    "Water conservation helps animals stay alive in extreme conditions.",
  ],
  [
    "Studying abroad",
    "On the exchange programme, we crossed an international border, exchanged our money and had our passports checked. For several of us it was the first time we had ever visited another",
    "Crossing an international border means entering a different country.",
  ],
  [
    "Reading together",
    "The library’s story hour introduces young readers to new words and gives them practice listening to longer stories. Teachers say the improvement in early literacy shows how much this weekly programme",
    "The improvement is in the literacy skills of young readers.",
  ],
  [
    "Choosing a venue",
    "We needed a room with wheelchair access, a projector and enough seats for fifty guests. The community hall met all three requirements, so we agreed it was entirely",
    "Meeting all the requirements makes the hall a good fit for the event.",
  ],
  [
    "A training review",
    "New employees were expected to use unfamiliar equipment after just a five-minute demonstration. Several had received no instructions at all. The review concluded that staff had been trained",
    "The demonstration and instructions fell short of what staff needed.",
  ],
  [
    "Finding volunteers",
    "Our training programme is working well, but very few people are signing up to volunteer. We need a way to attract new applicants. The question we still have to answer is",
    "Attracting new volunteers is a recruitment problem.",
  ],
  [
    "An international event",
    "This year’s online festival attracted musicians from six continents. Thanks to the live broadcast, people could tune in from almost every corner of the",
    "“Every corner of the world” describes places across the globe.",
  ],
];

const optionEdits = {
  "MCMA 11": { B: "how to build a vehicle to approach sharks", C: "how the US spends money" },
  "MCMA 15": { B: "Greater demand for specific technical skills", C: "More first-job opportunities for young people" },
  "MCSA 13": { A: "Happy to receive a handwritten note", B: "Encouraged", C: "Awkward", D: "Angry with the writer", E: "Indifferent to the letters" },
  "SMW 15": { A: "prevent that from happening", C: "protect workers from the effects of reduced employment" },
};
const promptEdits = {
  "MCMA 4": "What should a new restaurant employee learn for the first shift?",
  "MCMA 15": "What impacts of technological development on the job market does the speaker mention?",
};
for (const [section, scripts] of Object.entries({ MCSA, MCMA, SMW })) {
  assert.equal(scripts.length, Object.keys(out[section]).length);
  for (const { n, q, choices } of Object.values(out[section])) {
    const [title, audio, explanation] = scripts[n - 1];
    const ref = `${section} ${n}`;
    const [stem, ...parts] = q.trim().split(/(?:^|\s)([A-Z])\)\s+/);
    const keyed = new Map();
    for (let i = 0; i < parts.length; i += 2) {
      keyed.set(parts[i], clean(parts[i + 1]));
    }
    for (const choice of choices) {
      const [letter, value] = choice.split("\n");
      assert.equal(keyed.get(letter), clean(value), ref);
    }
    const edited = (letter) => optionEdits[ref]?.[letter] ?? keyed.get(letter).replace(/^[A-E]\. /, "");
    const options = [...keyed.keys()].map(edited);
    assert(options.length >= 3 && new Set(options).size === options.length);
    const answers = choices.map((choice) => edited(choice[0]));
    // Two items are filed under the opposite section in the booklet.
    const kind = section === "SMW" ? "missing" : answers.length > 1 ? "multiple" : "single";
    const prompt = promptEdits[ref] ?? (clean(stem) || "Which word or phrase completes the recording?");
    item(section, n, kind, title, "Adapted audio", { audio, prompt, options, answers, explanation });
  }
}

// Only the first SST item includes the full transcript. The remaining scripts
// expand the booklet's sample ideas into listening exercises for self-review.
const spokenSummaries = [
  [
    "A phone interview",
    out.SST[1].q,
    "Phone interviewees can convey enthusiasm through a confident voice, listen closely to each question and pause to organise their thoughts before answering clearly.",
    "Mention vocal energy, careful listening and the value of pausing before answering.",
  ],
  [
    "Welcoming new employees",
    "Think back to your first morning at a new job. How much of the welcome presentation could you remember by lunchtime? At our office, we used to spend three hours explaining company policies. Now we break the session into short activities. New employees meet their teams, practise a typical task and ask questions about their responsibilities. They see how people work together here, and by the end of the morning they feel more confident about starting work.",
    "Short, interactive orientation sessions introduce new employees to workplace rules, team culture and daily duties, helping them start work with greater confidence.",
    "Explain what new employees learn and how short activities help them settle in.",
  ],
  [
    "Communication skills",
    "When I recruit for a customer service position, I often ask applicants to describe a difficult conversation. Most have spent hours preparing a list of qualifications, yet very few have practised telling a story. I want to hear how they recognised that a customer was frustrated and how they explained a possible solution. If you have an interview coming up, practise describing a problem to a friend. Ask whether your friend could follow the story and understand how each person felt.",
    "Recruiters value candidates who can explain problems clearly and recognise emotions, so applicants should practise telling stories about how they handled difficult conversations.",
    "Connect the communication skills recruiters look for with a practical way to prepare for an interview.",
  ],
  [
    "Planning a rail journey",
    "Before buying a rail pass for your holiday, take a look at the route map in our brochure. Only the lines marked in blue accept this pass. If you’re a senior travelling on one of those lines, the discounted reservation fee is five dollars for a seat or twenty-five dollars for a sleeping berth. Spaces on overnight trains fill up quickly, especially on weekends. Please check that your preferred train has room before you make the rest of your travel arrangements.",
    "The rail pass covers selected routes, with discounted reservations for seniors costing five dollars per seat or twenty-five per berth. Travellers should confirm availability early.",
    "Include the route restrictions, both senior reservation prices and the advice to check availability.",
  ],
  [
    "Skilled trades in Canada",
    "At our careers fair in Canada last week, a student asked whether every well-paid job required a university degree. I introduced her to a plumber and a carpenter who had both learned their trades through apprenticeships. They described working on everything from new schools to repairs in older homes. Painters were there too, showing how they protect the surfaces of those buildings. For students who enjoy practical work, these trades can offer steady employment and good earning potential.",
    "Skilled trades such as plumbing, carpentry and painting help maintain Canadian buildings and can provide stable, well-paid careers without a university degree.",
    "Name some trades, explain their contribution to construction or repairs, and mention the career opportunities.",
  ],
  [
    "A park cleanup",
    "Thanks for coming along to help with the park this morning. We’ve set up three teams, and you’re free to choose the one you’d enjoy most. The first team will take bags and gloves along the river path to collect litter. The second will join our gardener to remove invasive plants from the flower beds. If you prefer painting, there are brushes beside the picnic shelter. We’re giving the wooden tables and chairs a fresh coat of paint before summer.",
    "Volunteers can help improve the park by choosing to collect litter, clear invasive plants with the gardener or repaint the picnic tables and chairs.",
    "Cover all three cleanup tasks and make clear that volunteers can choose their team.",
  ],
  [
    "Preparing fresh produce",
    "Before we start making lunch, let me show you how we prepare the fruit and vegetables in this kitchen. First, we check the labels on the salad bags to see which leaves have already been washed. We rinse loose produce under cool running water to remove dirt and reduce bacteria on the surface. For potatoes and other vegetables with firm skins, we use a clean brush to reach the little pockets of soil that water alone can miss.",
    "The kitchen team checks labels for prewashed greens, rinses loose produce to reduce dirt and bacteria, and scrubs firm vegetables with a clean brush.",
    "Mention checking labels, rinsing loose produce and brushing vegetables with firm skins.",
  ],
  [
    "Getting ready for school",
    "For parents, the first school morning can feel like a race against the clock. A little preparation the evening before can make it easier for everyone. Look through the school letter together so your child knows the teacher’s name. Put pencils and books in the school bag, and decide what to pack for lunch. In the morning, allow enough time for breakfast and a relaxed walk to school. A familiar routine can help a nervous child feel ready for the day.",
    "Parents can ease first-day nerves by reviewing the teacher’s name, preparing supplies and lunch in advance, and allowing time for a calm morning routine.",
    "Describe the evening preparations and how a relaxed morning helps a child adjust.",
  ],
  [
    "Telling your story at an interview",
    "As a manager, I often hear applicants say that they work well under pressure. What helps me understand them is a specific example. One candidate described a delivery that went missing just before an important event. She told me how worried she felt, why she called a second supplier and how she got everything ready in time. That short story showed me how she thinks and communicates. When you answer an interview question, give the listener a chance to picture what happened.",
    "Managers can assess how applicants think and communicate when candidates share a specific work experience and explain their feelings, decisions and results.",
    "Explain why a concrete example is useful and identify the details that make an interview story effective.",
  ],
  [
    "Finding your classroom",
    "Welcome to your first day at our school. Before you leave the hall, take a minute to read the timetable in your welcome folder. Beside each subject you’ll find your teacher’s name and the number of the classroom. Try to remember both so you can find your lessons easily. If you get lost, show the timetable to a member of staff. One last reminder for anyone buying lunch today. Please take your lunch money with you when you go to the cafeteria.",
    "New students should learn their teachers’ names and classroom numbers from the timetable, ask staff for directions if needed and bring money to buy lunch.",
    "Include the timetable details, where to seek directions and the reminder about lunch money.",
  ],
];
assert.equal(spokenSummaries.length, Object.keys(out.SST).length);
for (const { n, q } of Object.values(out.SST)) {
  const [title, audio, answer, explanation] = spokenSummaries[n - 1];
  const words = answer.split(/\s+/).length;
  const length = audio.split(/\s+/).length;
  assert(words >= 20 && words <= 30, `SST ${n} example length: ${words}`);
  assert(q ? q === audio : length >= 70 && length <= 100, `SST ${n} transcript`);
  item("SST", n, "spokenSummary", title, q ? "" : "Adapted audio",
    { audio, answers: [answer], explanation });
}

assert.equal(new Set(bank.map((q) => q.id)).size, bank.length);
const dir = new URL("../src/data/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("listening.json", dir), JSON.stringify(bank, null, 2) + "\n");
console.log(`Built ${bank.length} listening questions.`);
