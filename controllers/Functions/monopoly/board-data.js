// Desi Monopoly (Indian Edition) — 40-square board, decks, tokens, AI personas
// All values in ₹ Rupees (classic Monopoly × 10 scale for authentic feel)

export const CURRENCY = "₹";
export const STARTING_CASH = 15000;
export const GO_SALARY = 2000;
export const JAIL_INDEX = 10;
export const GO_TO_JAIL_INDEX = 30;
export const FREE_PARKING_INDEX = 20;
export const JAIL_FINE = 500;
export const MAX_PLAYERS = 6;
export const MAX_HOUSES = 4; // 5th level = Hotel

export const COLOR_GROUPS = {
  brown:     { label: "Old Lanes",     hex: "#7C4A2D", light: "#EFE3DA", members: [1, 3], houseCost: 500 },
  lightblue: { label: "Hill & Beach",  hex: "#3DA5D9", light: "#E0F2FA", members: [6, 8, 9], houseCost: 500 },
  pink:      { label: "Pink & Arts",   hex: "#D6458E", light: "#FCE3F0", members: [11, 13, 14], houseCost: 1000 },
  orange:    { label: "Food & Tech",   hex: "#E67E22", light: "#FDEBD9", members: [16, 18, 19], houseCost: 1000 },
  red:       { label: "Heritage Hub",  hex: "#D93636", light: "#FCE0E0", members: [21, 23, 24], houseCost: 1500 },
  yellow:    { label: "IT Corridor",   hex: "#E0A800", light: "#FCF3D1", members: [26, 27, 29], houseCost: 1500 },
  green:     { label: "Metro Prime",   hex: "#1E8E5A", light: "#DCF2E7", members: [31, 32, 34], houseCost: 2000 },
  darkblue:  { label: "Crown Jewel",   hex: "#1F3B8B", light: "#DDE3F5", members: [37, 39], houseCost: 2000 },
};

export const RAILROADS = [5, 15, 25, 35];
export const UTILITIES = [12, 28];

export const STATION_UPGRADES = [
  { level: 1, name: "Platform",     cost: 800,  rentBonus: 250 },
  { level: 2, name: "AC Lounge",    cost: 1000, rentBonus: 600 },
  { level: 3, name: "Express Line", cost: 1200, rentBonus: 1100 },
  { level: 4, name: "Bullet Hub",   cost: 1500, rentBonus: 1800 },
];

export const SERVICE_UPGRADES = {
  12: [ // Tata Power
    { level: 1, name: "Substation",  cost: 750, multBonus: 20 },
    { level: 2, name: "Solar Plant", cost: 750, multBonus: 40 },
    { level: 3, name: "Smart Grid",  cost: 750, multBonus: 60 },
    { level: 4, name: "Power Hub",   cost: 750, multBonus: 80 },
  ],
  28: [ // Jio Fiber
    { level: 1, name: "WiFi Node",   cost: 750, multBonus: 20 },
    { level: 2, name: "Fiber Hub",   cost: 750, multBonus: 40 },
    { level: 3, name: "5G Tower",    cost: 750, multBonus: 60 },
    { level: 4, name: "Cloud Core",  cost: 750, multBonus: 80 },
  ],
};

export const BOARD = [
  { index: 0,  type: "go",       icon: "▶",  name: "CHALO",            shortName: "CHALO",          subtitle: "Collect ₹2,000" },
  { index: 1,  type: "property", icon: "🛍️", name: "Chandni Chowk",    shortName: "Chandni\nChowk",  group: "brown",     price: 600,  rent: [20, 100, 300, 900, 1600, 2500], mortgage: 300 },
  { index: 2,  type: "chanda",   icon: "★",  name: "CHANDA",           shortName: "CHANDA",         subtitle: "Community" },
  { index: 3,  type: "property", icon: "⚓",  name: "Colaba Causeway",  shortName: "Colaba\nCauseway",group: "brown",     price: 600,  rent: [40, 200, 600, 1800, 3200, 4500], mortgage: 300 },
  { index: 4,  type: "tax",      icon: "₹",  name: "Income Tax",       shortName: "Income\nTax",    amount: 2000 },
  { index: 5,  type: "railroad", icon: "🚆", name: "Mumbai Local",     shortName: "Mumbai\nLocal",  price: 2000, mortgage: 1000 },
  { index: 6,  type: "property", icon: "🏖️", name: "Baga Beach",       shortName: "Baga\nBeach",    group: "lightblue", price: 1000, rent: [60, 300, 900, 2700, 4000, 5500], mortgage: 500 },
  { index: 7,  type: "kismat",   icon: "?",  name: "KISMAT",           shortName: "KISMAT",         subtitle: "Chance" },
  { index: 8,  type: "property", icon: "🏔️", name: "Mall Road Shimla", shortName: "Shimla\nMall",   group: "lightblue", price: 1000, rent: [60, 300, 900, 2700, 4000, 5500], mortgage: 500 },
  { index: 9,  type: "property", icon: "🍵", name: "Darjeeling Ridge", shortName: "Darjeeling",     group: "lightblue", price: 1200, rent: [80, 400, 1000, 3000, 4500, 6000], mortgage: 600 },

  { index: 10, type: "jail",     icon: "🚓", name: "THANA",            shortName: "THANA",          subtitle: "Just Visiting" },
  { index: 11, type: "property", icon: "🏰", name: "Hawa Mahal",       shortName: "Hawa\nMahal",    group: "pink",      price: 1400, rent: [100, 500, 1500, 4500, 6250, 7500], mortgage: 700 },
  { index: 12, type: "utility",  icon: "⚡", name: "Tata Power",       shortName: "Tata\nPower",    price: 1500, mortgage: 750 },
  { index: 13, type: "property", icon: "🎨", name: "Kala Ghoda",       shortName: "Kala\nGhoda",    group: "pink",      price: 1400, rent: [100, 500, 1500, 4500, 6250, 7500], mortgage: 700 },
  { index: 14, type: "property", icon: "🎭", name: "Hauz Khas",        shortName: "Hauz\nKhas",     group: "pink",      price: 1600, rent: [120, 600, 1800, 5000, 7000, 9000], mortgage: 800 },
  { index: 15, type: "railroad", icon: "🚇", name: "Delhi Metro",      shortName: "Delhi\nMetro",   price: 2000, mortgage: 1000 },
  { index: 16, type: "property", icon: "☕", name: "Indiranagar",      shortName: "Indira-\nnagar", group: "orange",    price: 1800, rent: [140, 700, 2000, 5500, 7500, 9500], mortgage: 900 },
  { index: 17, type: "chanda",   icon: "★",  name: "CHANDA",           shortName: "CHANDA",         subtitle: "Community" },
  { index: 18, type: "property", icon: "🎷", name: "Park Street",      shortName: "Park\nStreet",   group: "orange",    price: 1800, rent: [140, 700, 2000, 5500, 7500, 9500], mortgage: 900 },
  { index: 19, type: "property", icon: "💻", name: "Koramangala",      shortName: "Kora-\nmangala", group: "orange",    price: 2000, rent: [160, 800, 2200, 6000, 8000, 10000], mortgage: 1000 },

  { index: 20, type: "parking",  icon: "☕", name: "CHAI TAPRI",       shortName: "CHAI\nTAPRI",    subtitle: "Free Pot" },
  { index: 21, type: "property", icon: "🕌", name: "Charminar",        shortName: "Charminar",      group: "red",       price: 2200, rent: [180, 900, 2500, 7000, 8750, 10500], mortgage: 1100 },
  { index: 22, type: "kismat",   icon: "?",  name: "KISMAT",           shortName: "KISMAT",         subtitle: "Chance" },
  { index: 23, type: "property", icon: "🌳", name: "Koregaon Park",    shortName: "Koregaon\nPark", group: "red",       price: 2200, rent: [180, 900, 2500, 7000, 8750, 10500], mortgage: 1100 },
  { index: 24, type: "property", icon: "🏛️", name: "Connaught Place",  shortName: "Connaught\nPl.", group: "red",       price: 2400, rent: [200, 1000, 3000, 7500, 9250, 11000], mortgage: 1200 },
  { index: 25, type: "railroad", icon: "🚄", name: "Vande Bharat",     shortName: "Vande\nBharat",  price: 2000, mortgage: 1000 },
  { index: 26, type: "property", icon: "🏢", name: "Hitech City",      shortName: "Hitech\nCity",   group: "yellow",    price: 2600, rent: [220, 1100, 3300, 8000, 9750, 11500], mortgage: 1300 },
  { index: 27, type: "property", icon: "🚀", name: "Cyber Hub",        shortName: "Cyber\nHub",     group: "yellow",    price: 2600, rent: [220, 1100, 3300, 8000, 9750, 11500], mortgage: 1300 },
  { index: 28, type: "utility",  icon: "📶", name: "Jio Fiber",        shortName: "Jio\nFiber",     price: 1500, mortgage: 750 },
  { index: 29, type: "property", icon: "🌆", name: "MG Road BLR",      shortName: "MG Road\nBLR",   group: "yellow",    price: 2800, rent: [240, 1200, 3600, 8500, 10250, 12000], mortgage: 1400 },

  { index: 30, type: "gotojail", icon: "🚨", name: "GO TO THANA",      shortName: "GO TO\nTHANA",   subtitle: "Challan!" },
  { index: 31, type: "property", icon: "🌴", name: "Bandra West",      shortName: "Bandra\nWest",   group: "green",     price: 3000, rent: [260, 1300, 3900, 9000, 11000, 12750], mortgage: 1500 },
  { index: 32, type: "property", icon: "🌅", name: "Juhu Beach",       shortName: "Juhu\nBeach",    group: "green",     price: 3000, rent: [260, 1300, 3900, 9000, 11000, 12750], mortgage: 1500 },
  { index: 33, type: "chanda",   icon: "★",  name: "CHANDA",           shortName: "CHANDA",         subtitle: "Community" },
  { index: 34, type: "property", icon: "✨", name: "Marine Drive",     shortName: "Marine\nDrive",  group: "green",     price: 3200, rent: [280, 1500, 4500, 10000, 12000, 14000], mortgage: 1600 },
  { index: 35, type: "railroad", icon: "🚂", name: "Howrah Express",   shortName: "Howrah\nExp.",   price: 2000, mortgage: 1000 },
  { index: 36, type: "kismat",   icon: "?",  name: "KISMAT",           shortName: "KISMAT",         subtitle: "Chance" },
  { index: 37, type: "property", icon: "👑", name: "Lutyens' Delhi",   shortName: "Lutyens'\nDelhi",group: "darkblue",  price: 3500, rent: [350, 1750, 5000, 11000, 13000, 15000], mortgage: 1750 },
  { index: 38, type: "tax",      icon: "🧾", name: "GST Surcharge",    shortName: "GST\nTax",       amount: 1000 },
  { index: 39, type: "property", icon: "💎", name: "Antilia Lane",     shortName: "Antilia\nLane",  group: "darkblue",  price: 4000, rent: [500, 2000, 6000, 14000, 17000, 20000], mortgage: 2000 },
];

export const KISMAT_CARDS = [
  { id: "k1", title: "UPI Cashback Jackpot!", text: "Unexpected festival cashback hits your account. Collect ₹1,500.", action: "cash", amount: 1500 },
  { id: "k2", title: "Traffic Challan!", text: "Auto lane + no helmet caught on camera. Pay ₹500 to Chai Tapri pot.", action: "pot", amount: 500 },
  { id: "k3", title: "Advance to CHALO!", text: "Catch the morning local straight to CHALO. Collect ₹2,000.", action: "move", target: 0, collectGo: true },
  { id: "k4", title: "Bandra Weekend!", text: "Head to Bandra West for cold coffee. Pass CHALO? Collect ₹2,000.", action: "move", target: 31, collectGo: true },
  { id: "k5", title: "Go Straight to Thana!", text: "Wrong-side driving right in front of the inspector. No ₹2,000 for you.", action: "jail" },
  { id: "k6", title: "VIP Jugaad Pass!", text: "Keep this Get Out of Thana Free card until you need it.", action: "jailCard" },
  { id: "k7", title: "Missed the Metro!", text: "Go back 3 spaces to catch the next train.", action: "back", steps: 3 },
  { id: "k8", title: "Vande Bharat Express!", text: "Zip straight to Vande Bharat. Pass CHALO? Collect ₹2,000.", action: "move", target: 25, collectGo: true },
  { id: "k9", title: "Dream11 Mega Win!", text: "Your captain finally scored a century! Collect ₹2,000.", action: "cash", amount: 2000 },
  { id: "k10", title: "Repair Monsoon Leaks!", text: "Pay ₹250 per house and ₹1,000 per hotel to Chai Tapri pot.", action: "repairs", house: 250, hotel: 1000 },
  { id: "k11", title: "Chai Party Tax!", text: "Pay every other player ₹250 for cutting chai & samosas.", action: "payAll", amount: 250 },
  { id: "k12", title: "Antilia Invitation!", text: "Advance to Antilia Lane. Watch out for the rent!", action: "move", target: 39, collectGo: true },
  { id: "k13", title: "Surge Pricing!", text: "2.8× cab surge in Bengaluru rain. Pay ₹400 to Chai Tapri pot.", action: "pot", amount: 400 },
  { id: "k14", title: "IT Bonus Credited!", text: "Appraisal went surprisingly well. Collect ₹1,000.", action: "cash", amount: 1000 },
];

export const CHANDA_CARDS = [
  { id: "c1", title: "Dadi's Shagun!", text: "She secretly slipped a crisp envelope into your pocket. Collect ₹1,000.", action: "cash", amount: 1000 },
  { id: "c2", title: "Wedding Season!", text: "Three cousins getting married this month. Pay ₹1,000 to Chai Tapri pot.", action: "pot", amount: 1000 },
  { id: "c3", title: "Tax Refund Approved!", text: "Income Tax portal actually worked today! Collect ₹500.", action: "cash", amount: 500 },
  { id: "c4", title: "Chanda From Every Friend!", text: "Your birthday dinner split finally came in. Collect ₹300 from each player.", action: "collectAll", amount: 300 },
  { id: "c5", title: "Doctor & Medicines", text: "Too much street momo last night. Pay ₹500 to Chai Tapri pot.", action: "pot", amount: 500 },
  { id: "c6", title: "Sold Old Phone on OLX!", text: "Buyer didn't even bargain! Collect ₹1,200.", action: "cash", amount: 1200 },
  { id: "c7", title: "Society Maintenance", text: "Pay ₹400 per house and ₹1,150 per hotel to Chai Tapri pot.", action: "repairs", house: 400, hotel: 1150 },
  { id: "c8", title: "VIP Jugaad Pass!", text: "Your uncle knows the DSP. Keep this Get Out of Thana Free card.", action: "jailCard" },
  { id: "c9", title: "Advance to CHALO!", text: "Smooth green signals all the way. Collect ₹2,000.", action: "move", target: 0, collectGo: true },
  { id: "c10", title: "Go to Thana!", text: "Caught playing loud DJ after 10 PM. Go straight to Thana.", action: "jail" },
  { id: "c11", title: "Freelance Invoice Paid!", text: "Client paid *before* the deadline. Miracle! Collect ₹1,500.", action: "cash", amount: 1500 },
  { id: "c12", title: "Wifi & OTT Renewal", text: "Forgot to cancel 6 annual subscriptions. Pay ₹600 to Chai Tapri pot.", action: "pot", amount: 600 },
  { id: "c13", title: "Diwali Bonus!", text: "Full box of dry fruits + ₹2,000 cash. Collect ₹2,000.", action: "cash", amount: 2000 },
  { id: "c14", title: "Flatmate Finally Paid Rent!", text: "It only took 4 months. Collect ₹750.", action: "cash", amount: 750 },
];

export const TOKENS = [
  { id: "auto",     code: "A", label: "Auto",     emoji: "🛺", color: "#F59E0B", dark: "#92400E" },
  { id: "chai",     code: "C", label: "Chai",     emoji: "☕", color: "#0D9488", dark: "#115E59" },
  { id: "scooter",  code: "S", label: "Scooter",  emoji: "🛵", color: "#E11D48", dark: "#881337" },
  { id: "crown",    code: "K", label: "Crown",    emoji: "👑", color: "#7C3AED", dark: "#4C1D95" },
  { id: "bat",      code: "B", label: "Bat",      emoji: "🏏", color: "#2563EB", dark: "#1E3A8A" },
  { id: "elephant", code: "E", label: "Elephant", emoji: "🐘", color: "#16A34A", dark: "#14532D" },
];

export const AI_PERSONAS = [
  { name: "ChachaJi",    style: "warm witty retired investor who loves smart real estate deals and hates overpaying" },
  { name: "StartupBro",  style: "calm tech founder who thinks in cashflow and laughs off big rents" },
  { name: "AuntyJi",     style: "sharp observant neighbour who loves good bargains and celebrates collecting rent" },
  { name: "JugaadKing",  style: "clever street-smart friend who collects railways and keeps jokes casual and light" },
];

export function formatRupees(n) {
  const neg = n < 0;
  const abs = Math.abs(Math.round(n));
  // Indian digit grouping (e.g., 1,25,000)
  const s = String(abs);
  let out = s;
  if (s.length > 3) {
    const last3 = s.slice(-3);
    const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    out = `${rest},${last3}`;
  }
  return `${neg ? "-" : ""}${CURRENCY}${out}`;
}
