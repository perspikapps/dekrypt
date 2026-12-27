/**
 * French (fr-FR) text, by its British English (en-GB) source. Placeholders are {0}, {1}...
 * Write plain spaces before : ; ? ! and inside « »: `t` makes them non-breaking.
 *
 * @format
 */

export const FR = {
    // Header and introduction
    'Everything is wiped when this reaches zero. Any activity restarts it.':
        'Tout est effacé quand ce compteur atteint zéro. Toute activité le relance.',
    'Auto-wipe': 'Effacement auto',
    // The switch shows the other language, in that language.
    FR: 'EN',
    'fr-FR': 'en-GB',
    'FR, version française': 'EN, English version',
    'Wipe all': 'Tout effacer',
    'Source code on GitHub': 'Code source sur GitHub',
    ', stars: {0}': ', étoiles : {0}',
    'Create keys, then encrypt and decrypt SOPS, age and GPG secrets in this tab. Nothing is sent, nothing is stored.':
        'Créez des clés, puis chiffrez et déchiffrez des secrets SOPS, age et GPG dans cet onglet. Rien n’est envoyé, rien n’est conservé.',
    'Everything was wiped.': 'Tout a été effacé.',
    'Everything was wiped after 5 minutes without activity.':
        'Tout a été effacé après 5 minutes sans activité.',
    'deKrypt does not run inside another page. Open it directly.':
        'deKrypt ne fonctionne pas à l’intérieur d’une autre page. Ouvrez-le directement.',

    // Menus. These are capitalised by the style sheet, word by word: keep them to one word.
    'What do you want to do?': 'Que voulez-vous faire ?',
    keys: 'clés',
    encrypt: 'chiffrer',
    decrypt: 'déchiffrer',
    generate: 'générer',
    'Working…': 'Patientez…',

    // Keys
    'Create a key': 'Créer une clé',
    Type: 'Type',
    Format: 'Format',
    Classic: 'Classique',
    'Post-quantum': 'Post-quantique',
    Size: 'Taille',
    Name: 'Nom',
    Email: 'E-mail',
    'Both are written in the public key. To sign Git commits, use the email of your Git account.':
        'Les deux sont inscrits dans la clé publique. Pour signer des commits Git, utilisez l’e-mail de votre compte Git.',
    'To sign with OpenSSL, or to encrypt with SOPS and age, which read the public key in SSH format.':
        'Pour signer avec OpenSSL, ou pour chiffrer avec SOPS et age, qui lisent la clé publique au format SSH.',
    'An RSA key for GnuPG: to sign Git commits, packages or files, or to encrypt with SOPS and GnuPG.':
        'Une clé RSA pour GnuPG : pour signer des commits Git, des paquets ou des fichiers, ou pour chiffrer avec SOPS et GnuPG.',
    'The simplest choice to encrypt with SOPS or age. It cannot sign.':
        'Le choix le plus simple pour chiffrer avec SOPS ou age. Elle ne permet pas de signer.',
    'An age key that also resists future quantum computers. It needs sops 3.12 or age 1.3, or later, and cannot be mixed with other keys in one file.':
        'Une clé age qui résiste aussi aux futurs ordinateurs quantiques. Elle nécessite sops 3.12 ou age 1.3, ou une version ultérieure, et ne peut pas être mélangée à d’autres clés dans un même fichier.',
    '{0} private key{1}': 'Clé privée {0}{1}',
    '{0} public key{1}': 'Clé publique {0}{1}',
    '{0} public key, SSH format': 'Clé publique {0}, format SSH',
    'Post-quantum age': 'age post-quantique',
    'Hide private key': 'Masquer la clé privée',
    'Reveal private key': 'Révéler la clé privée',
    'Copy {0}': 'Copier {0}',
    'Download {0}': 'Télécharger {0}',
    'Save the private key now: this page forgets it. It has no passphrase, so keep the file somewhere safe. Share only the public key.':
        'Enregistrez la clé privée maintenant : cette page l’oublie. Elle n’a pas de phrase secrète, conservez donc le fichier en lieu sûr. Ne partagez que la clé publique.',

    // Encrypt and decrypt
    'Encrypted file': 'Fichier chiffré',
    'Text or file to encrypt': 'Texte ou fichier à chiffrer',
    'Load file': 'Charger un fichier',
    'Load the file to process': 'Charger le fichier à traiter',
    'Paste here, or drop a file': 'Collez ici, ou déposez un fichier',
    'Binary file loaded ({0} bytes)': 'Fichier binaire chargé ({0} octets)',
    'Detect automatically': 'Détecter automatiquement',
    'Detect: {0}': 'Détecté : {0}',
    'SOPS binary': 'SOPS binaire',
    'age or GPG': 'age ou GPG',
    'Private keys': 'Clés privées',
    Show: 'Afficher',
    Hide: 'Masquer',
    Reveal: 'Révéler',
    Copy: 'Copier',
    Copied: 'Copié',
    'Copy failed': 'Échec de la copie',
    Download: 'Télécharger',
    'Load key file': 'Charger une clé',
    'Load a private key file': 'Charger un fichier de clé privée',
    'Load a public key file': 'Charger un fichier de clé publique',
    'age keys (one per line), RSA keys as PEM, or GPG keys, without a passphrase. You can enter several.':
        'Clés age (une par ligne), clés RSA au format PEM ou clés GPG, sans phrase secrète. Vous pouvez en saisir plusieurs.',
    'Recipients (public keys)': 'Destinataires (clés publiques)',
    'age, RSA (PEM or ssh-rsa) or GPG keys. Each of them will be able to decrypt the file.':
        'Clés age, RSA (PEM ou ssh-rsa) ou GPG. Chacune d’elles permettra de déchiffrer le fichier.',
    '(optional)': '(facultatif)',
    'Only values under matching keys are encrypted. All other values and comments stay readable.':
        'Seules les valeurs sous les clés correspondantes sont chiffrées. Les autres valeurs et les commentaires restent lisibles.',
    'Without it, everything is encrypted except keys that end in _unencrypted.':
        'Sans ce réglage, tout est chiffré sauf les clés qui se terminent par _unencrypted.',
    'Decrypted content': 'Contenu déchiffré',
    'Binary content, {0} bytes. Download it to use it.':
        'Contenu binaire, {0} octets. Téléchargez-le pour l’utiliser.',
    "The integrity check passed. The clipboard and downloaded files are outside this page's control: clear them yourself.":
        'Le contrôle d’intégrité est réussi. Le presse-papiers et les fichiers téléchargés échappent au contrôle de cette page : effacez-les vous-même.',

    // Help
    'Which keys work with which files?': 'Quelles clés pour quels fichiers ?',
    'SOPS files': 'Fichiers SOPS',
    '(YAML, JSON, dotenv, binary): age, RSA and GPG keys, alone or together. Any one of the matching private keys opens the file.':
        '(YAML, JSON, dotenv, binaire) : clés age, RSA et GPG, seules ou ensemble. Une seule des clés privées correspondantes suffit pour ouvrir le fichier.',
    'age files:': 'Fichiers age :',
    'age and RSA keys.': 'clés age et RSA.',
    'Post-quantum age keys:': 'Clés age post-quantiques :',
    'SOPS and age files, but never mixed with other kinds of keys.':
        'fichiers SOPS et age, mais jamais mélangées à d’autres types de clés.',
    'GPG messages:': 'Messages GPG :',
    'GPG keys only.': 'clés GPG uniquement.',
    'With the sops command, set SOPS_AGE_KEY_FILE to an age private key file, or SOPS_AGE_SSH_PRIVATE_KEY_FILE to an RSA one. GPG keys come from your GnuPG keyring.':
        'Avec la commande sops, indiquez un fichier de clé privée age dans SOPS_AGE_KEY_FILE, ou RSA dans SOPS_AGE_SSH_PRIVATE_KEY_FILE. Les clés GPG viennent de votre trousseau GnuPG.',
    'How this stays local': 'Pourquoi tout reste en local',
    'Be certain with real secrets: load this page, go offline (flight mode works), then enter your key. Everything still works. Wipe or close the tab before you reconnect.':
        'Pour en être certain avec de vrais secrets : chargez cette page, passez hors ligne (le mode avion convient), puis saisissez votre clé. Tout fonctionne encore. Effacez tout ou fermez l’onglet avant de vous reconnecter.',
    "Encryption runs in this tab, with the official age library, OpenPGP.js for GPG, and your browser's own cryptography.":
        'Le chiffrement s’exécute dans cet onglet, avec la bibliothèque officielle d’age, OpenPGP.js pour GPG et la cryptographie intégrée à votre navigateur.',
    "The page's security policy blocks all connections to servers once it has loaded.":
        'La politique de sécurité de la page bloque toute connexion à un serveur une fois qu’elle est chargée.',
    'It has no account, no cookies, no analytics, and writes nothing to browser storage.':
        'Elle n’a ni compte, ni cookies, ni mesure d’audience, et n’écrit rien dans le stockage du navigateur.',
    'Wipe all, leaving the page, or 5 minutes without activity clears every field.':
        '« Tout effacer », quitter la page ou 5 minutes sans activité vident tous les champs.',
    'It cannot protect you from a compromised device or from browser extensions that can read pages. You also trust whoever publishes this page, so for the most sensitive keys,':
        'Elle ne peut pas vous protéger d’un appareil compromis ni d’extensions de navigateur capables de lire les pages. Vous faites aussi confiance à ceux qui publient cette page : pour les clés les plus sensibles,',
    'build it from source': 'compilez-la depuis son code source',
    'and run it yourself.': 'et exécutez-la vous-même.',

    // Footer
    'Pragmatic solutions for platforms and the teams that ship them.':
        'Des solutions pragmatiques pour les plateformes et les équipes qui les livrent.',
    Platforms: 'Plateformes',
    Company: 'Entreprise',
    About: 'À propos',
    Careers: 'Carrières',
    'an Alaudida project': 'un projet Alaudida',
    'Made with': 'Fait avec',
    'in Tours': 'à Tours',
    'in Bristol': 'à Bristol',
    'on the train': 'dans le train',
    'in parallel': 'en parallèle',

    // Errors: files
    'Something went wrong.': 'Une erreur est survenue.',
    'This file is larger than 10 MB.': 'Ce fichier dépasse 10 Mo.',
    'The file could not be read.': 'Le fichier n’a pas pu être lu.',
    'The key file is not a text file.':
        'Le fichier de clé n’est pas un fichier texte.',
    'Paste or drop a file first.': 'Collez ou déposez d’abord un fichier.',
    'This is not an age or GPG encrypted file.':
        'Ce n’est pas un fichier chiffré avec age ou GPG.',
    "Your key does not match any of this file's recipients.":
        'Votre clé ne correspond à aucun des destinataires de ce fichier.',
    'This is already an encrypted file. Use Decrypt instead.':
        'Ce fichier est déjà chiffré. Utilisez plutôt Déchiffrer.',
    'This is already a SOPS encrypted file. Use Decrypt instead.':
        'Ce fichier est déjà chiffré avec SOPS. Utilisez plutôt Déchiffrer.',
    'Only SOPS files can mix GPG keys with age or RSA keys. Choose a SOPS format, or keep one kind of key.':
        'Seuls les fichiers SOPS peuvent mélanger des clés GPG avec des clés age ou RSA. Choisissez un format SOPS, ou gardez un seul type de clé.',
    'The armoured age data is damaged or incomplete.':
        'Les données age au format texte (armor) sont endommagées ou incomplètes.',
    'Integrity check failed: the age data was altered or is damaged.':
        'Échec du contrôle d’intégrité : les données age ont été modifiées ou sont endommagées.',
    'The GPG message is damaged or incomplete.':
        'Le message GPG est endommagé ou incomplet.',
    'Integrity check failed: the GPG message was altered or is damaged.':
        'Échec du contrôle d’intégrité : le message GPG a été modifié ou est endommagé.',
    'The file is not valid UTF-8 text.':
        'Le fichier n’est pas un texte UTF-8 valide.',
    'A value is not valid UTF-8 text.':
        'Une valeur n’est pas un texte UTF-8 valide.',
    'The file has a comment where a value is expected.':
        'Le fichier contient un commentaire là où une valeur est attendue.',
    'The file has a value where a comment is expected.':
        'Le fichier contient une valeur là où un commentaire est attendu.',
    'An integer is too large for SOPS and would lose precision. Put it in quotes.':
        'Un entier est trop grand pour SOPS et perdrait en précision. Mettez-le entre guillemets.',
    'Line {0} is not a valid dotenv line (KEY=value).':
        'La ligne {0} n’est pas une ligne dotenv valide (CLE=valeur).',
    'Dotenv files can only hold text values.':
        'Les fichiers dotenv ne peuvent contenir que des valeurs texte.',
    'This is not valid JSON.': 'Ce n’est pas du JSON valide.',
    'SOPS only supports JSON files whose top level is an object.':
        'SOPS n’accepte que les fichiers JSON dont le premier niveau est un objet.',
    'JSON cannot represent infinite or NaN numbers.':
        'JSON ne peut pas représenter les nombres infinis ou NaN.',
    'The YAML file is empty.': 'Le fichier YAML est vide.',
    'The YAML file is too large or too deeply nested.':
        'Le fichier YAML est trop volumineux ou comporte trop de niveaux imbriqués.',
    'The YAML file refers to an anchor that does not exist.':
        'Le fichier YAML fait référence à une ancre qui n’existe pas.',
    'The YAML file uses explicit tags, which cannot be preserved.':
        'Le fichier YAML utilise des tags explicites, qui ne peuvent pas être conservés.',
    'The YAML file has a tag that does not match its value.':
        'Le fichier YAML contient un tag qui ne correspond pas à sa valeur.',
    'SOPS only supports text keys. Put number, date, boolean or null keys in quotes.':
        'SOPS n’accepte que les clés texte. Mettez entre guillemets les clés qui sont des nombres, des dates, des booléens ou null.',
    'SOPS only supports YAML files whose top level is a mapping (key: value).':
        'SOPS n’accepte que les fichiers YAML dont le premier niveau est un mapping (clé: valeur).',
    'This is not valid YAML.': 'Ce n’est pas du YAML valide.',
    'This is not valid YAML (line {0}).':
        'Ce n’est pas du YAML valide (ligne {0}).',

    // Errors: SOPS
    'Integrity check failed: the file was altered or is damaged. Nothing was decrypted.':
        'Échec du contrôle d’intégrité : le fichier a été modifié ou est endommagé. Rien n’a été déchiffré.',
    'A value that should be encrypted is not in the SOPS format.':
        'Une valeur qui devrait être chiffrée n’est pas au format SOPS.',
    'A value that should be encrypted is not.':
        'Une valeur qui devrait être chiffrée ne l’est pas.',
    'The file uses a SOPS value type this app does not know.':
        'Le fichier utilise un type de valeur SOPS que cette application ne connaît pas.',
    'The regular expression is invalid or uses syntax that Go and JavaScript do not share.':
        'L’expression régulière est invalide ou utilise une syntaxe que Go et JavaScript n’ont pas en commun.',
    'This file already has a "sops" section, so it is already encrypted. Use Decrypt instead.':
        'Ce fichier a déjà une section « sops », il est donc déjà chiffré. Utilisez plutôt Déchiffrer.',
    'There is nothing to encrypt in this file.':
        'Il n’y a rien à chiffrer dans ce fichier.',
    'The encrypted_regex matches no key with a value, so the whole file would stay in plaintext.':
        'L’expression encrypted_regex ne correspond à aucune clé ayant une valeur : tout le fichier resterait en clair.',
    'No SOPS metadata was found in this file.':
        'Aucune métadonnée SOPS n’a été trouvée dans ce fichier.',
    'The SOPS metadata is damaged.': 'Les métadonnées SOPS sont endommagées.',
    'This file uses Shamir key groups, which are not supported.':
        'Ce fichier utilise des groupes de clés Shamir, qui ne sont pas pris en charge.',
    'This file selects values with comment rules, which are not supported.':
        'Ce fichier sélectionne les valeurs par des règles sur les commentaires, qui ne sont pas prises en charge.',
    'This file has no age, RSA or GPG recipient. Cloud keys are not supported.':
        'Ce fichier n’a aucun destinataire age, RSA ou GPG. Les clés cloud ne sont pas prises en charge.',
    'The SOPS metadata sets more than one encryption rule.':
        'Les métadonnées SOPS définissent plusieurs règles de chiffrement.',
    'The SOPS data key has an unexpected size.':
        'La clé de données SOPS a une taille inattendue.',
    'This is not a SOPS binary file: it has no "data" text.':
        'Ce n’est pas un fichier binaire SOPS : il n’a pas de texte « data ».',

    // Errors: keys
    'Enter a name for the GPG key, without brackets.':
        'Saisissez un nom pour la clé GPG, sans parenthèses ni chevrons.',
    'Enter a valid email address for the GPG key.':
        'Saisissez une adresse e-mail valide pour la clé GPG.',
    'Enter a private key.': 'Saisissez une clé privée.',
    'Enter at least one public key.': 'Saisissez au moins une clé publique.',
    'RSA keys must have at least 2048 bits.':
        'Les clés RSA doivent avoir au moins 2048 bits.',
    'Line {0} starts a GPG private key that is damaged or incomplete.':
        'La ligne {0} commence une clé privée GPG endommagée ou incomplète.',
    'Line {0} starts a GPG private key that has a passphrase, which is not supported.':
        'La ligne {0} commence une clé privée GPG protégée par une phrase secrète, ce qui n’est pas pris en charge.',
    'Line {0} starts a PEM private key that is damaged or is not an RSA key.':
        'La ligne {0} commence une clé privée PEM endommagée ou qui n’est pas une clé RSA.',
    'Line {0} starts a key of an unsupported kind. Use an unencrypted PKCS#8 PEM (-----BEGIN PRIVATE KEY-----) or a GPG private key.':
        'La ligne {0} commence une clé d’un type non pris en charge. Utilisez un PEM PKCS#8 non chiffré (-----BEGIN PRIVATE KEY-----) ou une clé privée GPG.',
    'Line {0} is not a valid private key (AGE-SECRET-KEY-1..., AGE-SECRET-KEY-PQ-1..., PEM or GPG).':
        'La ligne {0} n’est pas une clé privée valide (AGE-SECRET-KEY-1..., AGE-SECRET-KEY-PQ-1..., PEM ou GPG).',
    'Recipient {0} is a private key. Enter the matching public key.':
        'Le destinataire {0} est une clé privée. Saisissez la clé publique correspondante.',
    'Recipient {0} is a damaged or incomplete GPG public key.':
        'Le destinataire {0} est une clé publique GPG endommagée ou incomplète.',
    'Recipient {0} is a GPG key that cannot encrypt: it is expired, revoked, too weak or only signs.':
        'Le destinataire {0} est une clé GPG qui ne peut pas chiffrer : elle est expirée, révoquée, trop faible ou sert uniquement à signer.',
    'Recipient {0} is an RSA key with less than 2048 bits.':
        'Le destinataire {0} est une clé RSA de moins de 2048 bits.',
    'Recipient {0} is damaged or is not an RSA public key.':
        'Le destinataire {0} est endommagé ou n’est pas une clé publique RSA.',
    'Recipient {0} is not a valid public key (age1..., age1pq1..., PEM, ssh-rsa or GPG).':
        'Le destinataire {0} n’est pas une clé publique valide (age1..., age1pq1..., PEM, ssh-rsa ou GPG).',
    'Do not mix age1pq1... with other recipients: the file would lose its post-quantum protection.':
        'Ne mélangez pas age1pq1... avec d’autres destinataires : le fichier perdrait sa protection post-quantique.',
}

/** Any text the page can show. Typed, so that the build fails when a message has no translation. */
export type Message = keyof typeof FR
