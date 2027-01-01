const mongoose = require("mongoose");
require("./config/db");
const AgentType = require("./models/AgentType");

const CATALOGUE = [
  {
    match: "Daily Planning",
    iconName: "CalendarDay",
    examplePrompt: "Plan my day",
    exampleOutputs: ["Daily plan", "Priority list", "Reminders", "Meeting notes", "Tomorrow's tasks"],
  },
  {
    match: "Email and Communication",
    iconName: "Envelope",
    examplePrompt: "Reply to my new enquiries",
    exampleOutputs: ["Draft replies", "Follow-ups", "Inbox summary", "Meeting invite", "Message templates"],
  },
  {
    match: "Family, Pets, Household",
    iconName: "House",
    examplePrompt: "Organise our family week",
    exampleOutputs: ["Family calendar", "Chore list", "Vet reminder", "Bill reminders", "Birthday list"],
  },
  {
    match: "Files, Documents, and Notes",
    iconName: "FolderOpen",
    examplePrompt: "Tidy up my documents",
    exampleOutputs: ["Sorted folders", "Summaries", "Meeting notes", "Letters", "PDF reports"],
  },
  {
    match: "Food, Grocery, Shopping",
    iconName: "BasketShopping",
    examplePrompt: "Plan meals for the week",
    exampleOutputs: ["Meal plan", "Shopping list", "Recipes", "Price comparison", "Order draft"],
  },
  {
    match: "Health and Fitness",
    iconName: "HeartPulse",
    examplePrompt: "Make me a gym routine",
    exampleOutputs: ["Workout plan", "Habit tracker", "Meal ideas", "Progress chart", "Reminders"],
  },
  {
    match: "Learning and Research",
    iconName: "GraduationCap",
    examplePrompt: "Help me learn Spanish",
    exampleOutputs: ["Study plan", "Flashcards", "Quiz", "Research summary", "Reading list"],
  },
  {
    match: "Maps, Local Life, Weather",
    iconName: "LocationDot",
    examplePrompt: "What can we do this weekend?",
    exampleOutputs: ["Local ideas", "Weather check", "Route plan", "Opening times", "Day plan"],
  },
  {
    match: "Music and Entertainment",
    iconName: "Music",
    examplePrompt: "Find something for tonight",
    exampleOutputs: ["Playlist", "Film picks", "Event ideas", "Watch list", "Party plan"],
  },
  {
    match: "Personal Finance and Admin",
    iconName: "FileInvoice",
    examplePrompt: "Make an invoice for Sam",
    exampleOutputs: ["Invoice", "Budget sheet", "Expense report", "Payment reminder", "Renewal list"],
  },
  {
    match: "SEO Agent",
    iconName: "MagnifyingGlass",
    examplePrompt: "Get more visitors to my site",
    exampleOutputs: ["Keyword list", "Page fixes", "Ranking report", "Meta descriptions", "Content plan"],
  },
  {
    match: "Smart Home",
    iconName: "Lightbulb",
    examplePrompt: "Set up an evening routine",
    exampleOutputs: ["Evening scene", "Device list", "Schedules", "Energy tips", "Alerts"],
  },
  {
    match: "Social Media",
    iconName: "Hashtag",
    examplePrompt: "Plan this week's posts",
    exampleOutputs: ["Post drafts", "Captions", "Content calendar", "Image ideas", "Comment replies"],
  },
  {
    match: "Travel",
    iconName: "Plane",
    examplePrompt: "Plan a trip to Paris",
    exampleOutputs: ["Itinerary", "Packing list", "Budget", "Booking checklist", "Travel reminders"],
  },
  {
    match: "Application Operations Tooling",
    iconName: "Server",
    examplePrompt: "Check my app is healthy",
    exampleOutputs: ["Health report", "Error summary", "Backup checklist", "Update plan", "Alerts"],
  },
  {
    match: /^App Builder & Site Tooling/i,
    iconName: "Globe",
    examplePrompt: "Build a website for my café",
    exampleOutputs: ["Website", "Online menu", "Booking page", "Contact form", "Mobile layout"],
  },
];

function findEntry(name) {
  const value = String(name || "").trim();
  return CATALOGUE.find((entry) =>
    typeof entry.match === "string"
      ? entry.match.toLowerCase() === value.toLowerCase()
      : entry.match.test(value)
  );
}

(async () => {
  try {
    await mongoose.connection.asPromise();
    const raw = await mongoose.connection.db.collection("agenttypes").find({}).toArray();
    let updated = 0;

    for (const doc of raw) {
      const entry = findEntry(doc.name);
      const set = {};
      if (doc.order === undefined || doc.order === null) {
        set.order = entry ? CATALOGUE.indexOf(entry) : Number.MAX_SAFE_INTEGER;
      }
      if (entry) {
        if (!doc.iconName) set.iconName = entry.iconName;
        if (!doc.examplePrompt) set.examplePrompt = entry.examplePrompt;
        if (!Array.isArray(doc.exampleOutputs) || !doc.exampleOutputs.length) {
          set.exampleOutputs = entry.exampleOutputs;
        }
      }
      if (Object.keys(set).length) {
        await AgentType.findByIdAndUpdate(doc._id, { $set: set });
        updated += 1;
        console.log(`set ${doc.name}: order=${set.order ?? doc.order ?? "(unchanged)"}`);
      }
    }

    console.log(`agent type order migration complete (${updated} updated)`);
  } catch (err) {
    console.error("agent type order migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
})();
