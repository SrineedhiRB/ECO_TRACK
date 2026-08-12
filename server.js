const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 5000;
const DB_FILE = path.join(__dirname, 'database.json');

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

// Initialize Database
if (!fs.existsSync(DB_FILE)) {
    const initialData = { users: [], emissions: [] };
    fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2));
}

function readDB() {
    try {
        const data = fs.readFileSync(DB_FILE);
        return JSON.parse(data);
    } catch (err) {
        return { users: [], emissions: [] };
    }
}

function writeDB(data) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// Helper: Generate simple token
const generateToken = () => Math.random().toString(36).substr(2);

// Emission Factors (kg CO2e per unit)
const GLOBAL_EMISSION_FACTORS = {
    'electricity': 0.85, // per kWh
    'gas': 2.98,        // per kg
    'apple': 0.4,       // per kg
    'milk': 1.2,        // per L
    'rice': 2.7,        // per kg
    'chicken': 6.9,     // per kg
    'beef': 27.0,       // per kg
    'vegetable': 0.5,   // avg per kg
    'fruit': 0.4,       // avg per kg
    'plastic': 0.1,     // per bag/item
    'bag': 0.1,
    'dal': 1.5,
    'oil': 1.8,
    'wheat': 1.2,
    'bread': 0.7,
    'egg': 0.3,
    'potato': 0.3,
    'tomato': 0.2,
    'onion': 0.2,
    'cheese': 2.5,
    'sugar': 1.0,
    'juice': 0.8,
    'cream': 2.0,
    'paneer': 2.2,
    'default': 1.5
};

// ================= ROUTES =================

// 1. REGISTER
app.post('/api/auth/register', (req, res) => {
    const { name, email, username, password, accountType, gender } = req.body;
    const db = readDB();

    if (db.users.find(u => u.username === username)) {
        return res.status(400).json({ message: 'Username already exists' });
    }

    const newUser = {
        id: Date.now().toString(),
        name,
        email,
        username,
        password, // In a real app, hash this!
        accountType,
        gender,
        ecoCoins: 100, // Sign up bonus
        joinedDate: new Date().toISOString()
    };

    db.users.push(newUser);
    writeDB(db);

    res.status(201).json({ message: 'User registered successfully' });
});

// 2. LOGIN
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    const db = readDB();

    const user = db.users.find(u => u.username === username && u.password === password);

    if (!user) {
        return res.status(401).json({ message: 'Invalid credentials' });
    }

    // Return user info (excluding password)
    const { password: _, ...userWithoutPass } = user;
    res.json({
        token: generateToken(), // Mock token
        ...userWithoutPass
    });
});

// MIDDLEWARE to mimic auth check (using token presence)
const authenticate = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) return res.status(401).json({ message: 'No token provided' });
    // In a real app, verify token. Here we just accept it.
    next();
};

// 3. DASHBOARD SUMMARY
app.get('/api/dashboard/summary', authenticate, (req, res) => {
    const db = readDB();
    const history = db.emissions;

    // Calculate summary
    const today = new Date().toISOString().split('T')[0];
    const currentMonth = new Date().getMonth();
    const currentYear = new Date().getFullYear();

    const daily = history.filter(e => e.date.startsWith(today))
        .reduce((sum, e) => sum + e.totalEmissions, 0);

    const monthly = history.filter(e => {
        const d = new Date(e.date);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    }).reduce((sum, e) => sum + e.totalEmissions, 0);

    const yearly = history.filter(e => new Date(e.date).getFullYear() === currentYear)
        .reduce((sum, e) => sum + e.totalEmissions, 0);

    // Find highest contributor category
    const categoryTotals = {};
    history.forEach(e => {
        if (!categoryTotals[e.category]) categoryTotals[e.category] = 0;
        categoryTotals[e.category] += e.totalEmissions;
    });
    let highestContributor = 'none';
    let maxVal = 0;
    for (const [cat, val] of Object.entries(categoryTotals)) {
        if (val > maxVal) {
            maxVal = val;
            highestContributor = cat;
        }
    }

    res.json({
        summary: { daily, monthly, yearly },
        highestContributor,
        isEstimated: history.length === 0
    });
});

// 4. DASHBOARD STATS
app.get('/api/dashboard/stats', authenticate, (req, res) => {
    const db = readDB();
    res.json({
        completedTasks: 3, // Mock value
        daysTracked: new Set(db.emissions.map(e => e.date.split('T')[0])).size || 1
    });
});

// 5. EMISSIONS HISTORY
app.get('/api/emissions/history', authenticate, (req, res) => {
    const db = readDB();
    const { category } = req.query;

    let history = db.emissions;
    if (category) {
        history = history.filter(e => e.category.toLowerCase() === category.toLowerCase());
    }

    // Sort newest first
    history.sort((a, b) => new Date(b.date) - new Date(a.date));

    res.json(history);
});

// 6. DELETE EMISSION
app.delete('/api/emissions/:id', authenticate, (req, res) => {
    const { id } = req.params;
    const db = readDB();

    const initialLength = db.emissions.length;
    db.emissions = db.emissions.filter(e => e.id !== id);

    if (db.emissions.length === initialLength) {
        return res.status(404).json({ message: 'Record not found' });
    }

    writeDB(db);
    res.json({ message: 'Record deleted successfully' });
});

// 7. CALCULATE & SAVE
app.post('/api/emissions/calculate', authenticate, (req, res) => {
    const { type, data, accountType } = req.body;

    let emissions = 0;
    console.log(`--- CALCULATING EMISSIONS [${type}] ---`);
    console.log(JSON.stringify(data, null, 2));
    console.log('--------------------------------------');

    // Helper to find factor
    const getFactor = (name) => {
        const lowerName = name.toLowerCase();
        for (const [key, val] of Object.entries(GLOBAL_EMISSION_FACTORS)) {
            if (lowerName.includes(key)) return val;
        }
        return GLOBAL_EMISSION_FACTORS.default;
    };

    if (type === 'electricity') {
        emissions = data.units * GLOBAL_EMISSION_FACTORS.electricity;
    } else if (type === 'gas') {
        emissions = data.kg * GLOBAL_EMISSION_FACTORS.gas;
    } else if (type === 'grocery') {
        if (data.items && Array.isArray(data.items)) {
            // Calculate emission for each item
            data.items.forEach(item => {
                const factor = getFactor(item.name);
                const itemEmission = parseFloat((item.quantity * factor).toFixed(2));

                // Update item with emission details for frontend display
                item.emissionFactor = factor;
                item.itemEmission = itemEmission;

                emissions += itemEmission;
            });

            // Add bag emission if applicable
            if (data.bagType && data.bagType !== 'NONE') {
                // Assuming bag quantity roughly tracks with every 5 items or just a flat rate? 
                // Using simplified logic: 1 bag per transaction for simplicity or based on type.
                // Let's stick to the items array for the main layout, but add overhead if needed.
                // For now, let's just make sure items sum up.
            }
        }
    } else {
        return res.status(400).json({ message: 'Invalid type' });
    }

    emissions = parseFloat(emissions.toFixed(2));

    // --- ENHANCED ANALYSIS ---
    let isFamily = (accountType === 'family');
    let limit = isFamily ? 150 : 50; // Dynamic thresholds
    let statusLabel = 'Safe';
    let suggestions = [];

    if (emissions > limit) {
        statusLabel = 'Danger - High Impact';

        if (type === 'electricity') {
            suggestions = [
                "Switch to LED bulbs immediately to cut lighting costs by 50%.",
                "Unplug devices like TVs and computers when not in use (Vampire Power).",
                "Consider servicing your AC units; clogged filters increase power by 15%."
            ];
        } else if (type === 'gas') {
            suggestions = [
                "Use pressure cookers to speed up cooking and save gas.",
                "Ensure the flame is blue; yellow flame indicates wastage.",
                "Cover pans while cooking to retain heat and cook faster."
            ];
        } else if (type === 'grocery') {
            suggestions = [
                "Avoid single-use plastics; they add significant hidden carbon costs.",
                "Buy local and seasonal produce to cut transport emissions.",
                "Reduce meat consumption; plant-based diets have lower footprints."
            ];
        }
    } else {
        statusLabel = 'Ok - Within Efficient Limits';
        suggestions = [
            "Great job! Keep maintaining this efficiency.",
            "Share your tips with friends to earn extra Eco Coins.",
            "Try to reduce by another 5% next time to reach 'Super Saver' status."
        ];
    }

    const newRecord = {
        id: Date.now().toString(),
        date: new Date().toISOString(),
        category: type,
        totalEmissions: emissions,
        details: data,
        analysis: { statusLabel, suggestions }
    };

    const db = readDB();
    db.emissions.push(newRecord);

    // Award coins
    if (db.users.length > 0) {
        db.users[0].ecoCoins += 20;
    }

    writeDB(db);
    console.log(`✅ RECORD SAVED TO DATABASE: ${newRecord.id} | Type: ${type} | Emissions: ${emissions}`);

    res.json({
        totalEmissions: emissions,
        breakdown: { [type]: emissions },
        record: newRecord,
        statusLabel,
        suggestions
    });
});

// 7. ANALYZE BILL (AI MOCK)
app.post('/api/emissions/analyze-bill', authenticate, (req, res) => {
    const { billText } = req.body;
    console.log('--- RECEIVED OCR TEXT ---');
    console.log(billText);
    console.log('-------------------------');
    const lowerText = billText.toLowerCase();

    let type = 'Unknown';
    if (lowerText.includes('electricity') || lowerText.includes('kwh')) type = 'Electricity';
    else if (lowerText.includes('gas') || lowerText.includes('lpg')) type = 'Gas';
    else if (lowerText.includes('food') || lowerText.includes('market') || lowerText.includes('store') || lowerText.includes('grocery')) type = 'Grocery';

    let detectedItems = [];
    let carbonEmissions = 0;

    // Improved Pattern Matching Parser
    const lines = lowerText.split('\n');
    lines.forEach(line => {
        // Clean line
        const cleanLine = line.replace(/[~&|™©®]/g, '').trim();
        if (cleanLine.length < 3) return;

        // Look for known items
        let matchedItem = null;
        let factor = 0;

        for (const [key, val] of Object.entries(GLOBAL_EMISSION_FACTORS)) {
            if (cleanLine.includes(key)) {
                matchedItem = key;
                factor = val;
                break;
            }
        }

        if (matchedItem) {
            // Try to extract quantity (e.g., "5.000", "5 kg", "500 g", "2 L", "3 pcs")
            const qtyMatch = cleanLine.match(/(\d+(\.\d+)?)\s*(kg|g|gm|l|ml|pcs|pack)/);
            if (qtyMatch) {
                let qty = parseFloat(qtyMatch[1]);
                const unit = qtyMatch[3];

                // Normalize to standard units (kg, L)
                if (unit === 'g' || unit === 'gm') qty = qty / 1000;
                if (unit === 'ml') qty = qty / 1000;

                const co2Impact = parseFloat((qty * factor).toFixed(2));

                detectedItems.push({
                    name: matchedItem.charAt(0).toUpperCase() + matchedItem.slice(1),
                    quantity: `${qty} ${unit.includes('l') || unit.includes('ml') ? 'L' : 'kg'}`,
                    co2Impact: co2Impact
                });
                carbonEmissions += co2Impact;
            } else {
                // Try for standalone number near item name
                const numMatch = cleanLine.match(/(\d+(\.\d+)?)/);
                if (numMatch) {
                    let qty = parseFloat(numMatch[1]);
                    if (qty > 100 && matchedItem !== 'electricity') qty = 1; // Sanity check for price vs qty

                    detectedItems.push({
                        name: matchedItem.charAt(0).toUpperCase() + matchedItem.slice(1),
                        quantity: `${qty} unit`,
                        co2Impact: parseFloat((qty * factor).toFixed(2))
                    });
                    carbonEmissions += (qty * factor);
                } else {
                    detectedItems.push({
                        name: matchedItem.charAt(0).toUpperCase() + matchedItem.slice(1),
                        quantity: '1 kg',
                        co2Impact: factor
                    });
                    carbonEmissions += factor;
                }
            }
        }
    });

    // Final Type Refinement
    if (detectedItems.length > 0 && type === 'Unknown') {
        type = 'Grocery';
    }

    // Fallback if OCR found nothing recognizable
    if (detectedItems.length === 0) {
        type = 'Grocery';
        detectedItems.push({
            name: 'Miscellaneous Items',
            quantity: 'Batch estimate',
            co2Impact: 1.5
        });
        carbonEmissions = 1.5;
    }

    let reductionTips = [];
    if (type === 'Grocery') {
        reductionTips = [
            "Opt for loose produce without plastic packaging.",
            "Consider plant-based milk alternatives.",
            "Bring reusable bags."
        ];
    } else if (type === 'Electricity') {
        let units = 100; // Default fallback if nothing found

        const patterns = [
            /(\d+(\.\d+)?)\s*kwh/i,
            /units?\s*(?:consumed|billed|total)?\s*[:\-]?\s*(\d+(\.\d+)?)/i,
            /(\d+(\.\d+)?)\s*units?/i,
            /consumption\s*[:\-]?\s*(\d+(\.\d+)?)/i
        ];

        for (const pattern of patterns) {
            const match = lowerText.match(pattern);
            if (match) {
                units = parseFloat(match[1]);
                break;
            }
        }

        detectedItems = [{
            name: 'Energy Consumption',
            quantity: `${units} kWh`,
            co2Impact: parseFloat((units * GLOBAL_EMISSION_FACTORS.electricity).toFixed(2))
        }];
        carbonEmissions = detectedItems[0].co2Impact;

        reductionTips = [
            "Switch to LED bulbs to save up to 75% energy on lighting.",
            "Unplug unused devices to avoid 'vampire' power drain.",
            "Set your AC to 24°C; every degree lower increases bill by 6%."
        ];
    }

    let statusLabel = 'Fair';
    if (carbonEmissions < 10) statusLabel = 'Excellent - Low Impact';
    else if (carbonEmissions < 25) statusLabel = 'Good - Sustainable';
    else if (carbonEmissions < 50) statusLabel = 'Fair - Average Usage';
    else statusLabel = 'High - Attention Needed';

    const result = {
        billType: type,
        carbonEmissions: parseFloat(carbonEmissions.toFixed(2)),
        statusLabel,
        dominantContributor: detectedItems.length > 0 ? { name: detectedItems[0].name, impact: detectedItems[0].co2Impact } : { name: 'None', impact: 0 },
        detectedItems,
        reductionTips
    };

    res.json(result);
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
