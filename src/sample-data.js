// Sample categories and lists, loaded into an empty database.
const picture = (file, emoji, color, text) => ({ file: `${file}.svg`, emoji, color, text });

export const PICTURES = {
  water: picture("water", "🚿", "#cfe8f6", "Turn on the water"),
  soap: picture("soap", "🧼", "#e3dcf5", "Wash with soap"),
  shampoo: picture("shampoo", "🧴", "#f6e6c8", "Wash your hair"),
  rinse: picture("rinse", "💧", "#cfe8f6", "Rinse off"),
  bath: picture("bath", "🛁", "#d9efe6", "Dry with a towel"),
  dressed: picture("dressed", "👕", "#f8d9d3", "Get dressed"),
  teeth: picture("teeth", "🪥", "#d9efe6", "Brush your teeth"),

  plate: picture("plate", "🍽️", "#f6e6c8", "Put out the plate"),
  fork: picture("fork", "🍴", "#e4e6ea", "Fork and knife"),
  cup: picture("cup", "🥛", "#cfe8f6", "Pour a drink"),
  napkin: picture("napkin", "🧻", "#f8d9d3", "Add a napkin"),

  backpack: picture("backpack", "🎒", "#f8d9d3", "Pack your bag"),
  lunch: picture("lunch", "🥪", "#f6e6c8", "Pack your lunch"),
  bus: picture("bus", "🚌", "#fbeaa9", "Get on the bus"),
  pencil: picture("pencil", "✏️", "#e3dcf5", "Do your homework"),

  pajamas: picture("pajamas", "🩳", "#e3dcf5", "Put on pajamas"),
  story: picture("story", "📖", "#d9efe6", "Read a story"),
  bed: picture("bed", "🛏️", "#cfe8f6", "Get into bed"),
  moon: picture("moon", "🌙", "#d5d8ea", "Lights out"),

  star: picture("star", "⭐", "#fbeaa9", "Earn a star"),
  game: picture("game", "🎮", "#e3dcf5", "Play a game"),
  park: picture("park", "🌳", "#d9efe6", "Go to the park"),
  iceCream: picture("ice-cream", "🍦", "#f8d9d3", "Ice cream"),
};

const row = (key, label = "") => ({
  media: `samples/${PICTURES[key].file}`,
  text: PICTURES[key].text,
  label,
});

export const SAMPLE_CATEGORIES = [
  { name: "Bathroom", rows: ["water", "soap", "shampoo", "rinse", "bath", "dressed", "teeth"] },
  { name: "Bedtime", rows: ["pajamas", "story", "bed", "moon"] },
  { name: "Rewards", rows: ["star", "game", "park", "iceCream"] },
  { name: "School", rows: ["backpack", "lunch", "bus", "pencil"] },
  { name: "Table", rows: ["plate", "fork", "cup", "napkin"] },
].map(({ name, rows }) => ({ name, group: "", rows: rows.map((key) => row(key)) }));

export const SAMPLE_LISTS = [
  {
    name: "How to take a shower",
    group: "Routines",
    rows: ["water", "soap", "shampoo", "rinse", "bath", "dressed"].map((key) => row(key)),
  },
  {
    name: "Set the table",
    group: "Routines",
    rows: ["plate", "fork", "cup", "napkin"].map((key) => row(key)),
  },
  {
    name: "Night time, with times",
    group: "Schedules",
    rows: [
      row("pajamas", "7:00pm"),
      row("teeth", "7:15pm"),
      row("story", "7:30pm"),
      row("moon", "8:00pm"),
    ],
  },
];
