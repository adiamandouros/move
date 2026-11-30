// Greek names after a preposition. Greek puts a name after προς, από, ως,
// σε or για in the accusative: "προς Πειραιά", "ως Άγιο Αντώνιο", never
// "προς Πειραιάς". For most station and stop names that is the name itself
// (feminine and neuter ones, and those ending in a genitive: Δουκίσσης
// Πλακεντίας); a masculine one loses its final ς or turns -ος into -ο. Which
// is which can't be told from the letters, so every station, stop and
// direction ending in ς is listed: in ACCUSATIVE where it changes, in
// SAME_AFTER where it doesn't (test/greek.test.js checks the curated data
// has none left out). format() and formatHtml() (html.js) use it for a name
// put right after a preposition.

/** @type {Record<string, string>} */
export const ACCUSATIVE = {
    'Άγιος Αλέξανδρος': 'Άγιο Αλέξανδρο',
    'Άγιος Αντώνιος': 'Άγιο Αντώνιο',
    'Άγιος Γεώργιος': 'Άγιο Γεώργιο',
    'Άγιος Δημήτριος': 'Άγιο Δημήτριο',
    'Άγιος Ελευθέριος': 'Άγιο Ελευθέριο',
    'Άγιος Θωμάς': 'Άγιο Θωμά',
    'Άγιος Ιωάννης': 'Άγιο Ιωάννη',
    'Άγιος Νικόλαος': 'Άγιο Νικόλαο',
    'Άγιος Στέφανος': 'Άγιο Στέφανο',
    'Άλιμος': 'Άλιμο',
    'Ασπρόπυργος': 'Ασπρόπυργο',
    'Αυλώνας': 'Αυλώνα',
    'Ελαιώνας': 'Ελαιώνα',
    'Ευαγγελισμός': 'Ευαγγελισμό',
    'Ζέφυρος': 'Ζέφυρο',
    'Κεραμεικός': 'Κεραμεικό',
    'Κόρινθος': 'Κόρινθο',
    'Κορυδαλλός': 'Κορυδαλλό',
    'Νέα Πέραμος': 'Νέα Πέραμο',
    'Νέος Κόσμος': 'Νέο Κόσμο',
    'Πειραιάς': 'Πειραιά',
    'Περισσός': 'Περισσό',
    'Πύργος Βασιλίσσης': 'Πύργο Βασιλίσσης',
    'Ρέντης': 'Ρέντη',
    'Σταθμός Λαρίσσης': 'Σταθμό Λαρίσσης',
    'Ταύρος': 'Ταύρο',
    'Φλοίσβος': 'Φλοίσβο',
    'Χολαργός': 'Χολαργό',
};

// Names ending in ς that read the same after a preposition: genitives
// (Ακτή Ποσειδώνος) and feminine plurals (Αφίδνες). Only for the test.
export const SAME_AFTER = [
    '34ου Συντάγματος', 'Ακτή Ποσειδώνος', 'Αμφιθέας', 'Ασκληπιείο Βούλας', 'Αφίδνες', 'Αχιλλέως',
    'Δουκίσσης Πλακεντίας', 'Κέντρο Ιστιοπλοΐας', 'Κηφισίας', 'Λεωφ. Βουλιαγμένης', 'Μέγαρο Μουσικής',
    'Μηδείας - Μυκάλης', 'Μικράς Ασίας', 'Μπάτης', 'Παραλία Γλυφάδας', 'Πεντέλης', 'Πλατεία Ιπποδαμείας',
    'Τζιτζιφιές',
];

// A name as Greek says it after a preposition: accusative('Πειραιάς') is
// 'Πειραιά'. A note in brackets after it stays as it is ('Πειραιάς
// (Προαστιακός)' → 'Πειραιά (Προαστιακός)'), and each of a list does
// ('Πειραιάς, Κηφισιά' → 'Πειραιά, Κηφισιά'). Any other name, English
// ones too, comes back as it is.
/** @param {string} name */
export const accusative = name => name.split(', ')
    .map(one => one.replace(/^.*?(?= \(|$)/, head => ACCUSATIVE[head] ?? head))
    .join(', ');
