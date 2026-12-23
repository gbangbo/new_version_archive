import * as cryptojs from "crypto-js";

export const environment = {
    production: true,
    key: cryptojs.enc.Utf8.parse('1234567890123456'),
    iv: cryptojs.enc.Utf8.parse('1234567890123456'),

    /**
     * Serveur Archives pro
     */
    api_url: 'http://archivepro.ci:3500/parseur-awp/:',
    URL_API: 'http://api-ged.archivepro.ci/',

    /**
     * La route qfricaine LRA
     * http://larouteafricaine.com:81/?utm_source=chatgpt.com
     */
    // api_url: 'http://172.20.129.35:3500/parseur-awp/:',
    // URL_API: 'http://172.20.129.35/',

    /**
     * Ferkessédougou
     */
    // api_url: 'https://archivepro.conseiltchologo.local/parseur-awp/:',
    // URL_API: 'https://archivepro.conseiltchologo.local/',

    /**
     * EKDS
     */
    // api_url: 'http://192.168.1.65/parseur-awp/:',
    // URL_API: 'http://192.168.1.65/',

    // api_url: 'http://192.168.1.65:3500/parseur-awp/:',
    // URL_API: 'http://192.168.1.65/',


    CONFIG: {
        APP_NAME: 'ARCHIVE WEB PRO',
        API: '',
        APP_VERSION: '1.1',
        APP_CDN: '',
        APP_LOCAL_CDN: '',
        APP_API_URI: '',
        SRV_REST: 'api',
        PRODUIT: 'ARCHVAGE ELECTRONIQUE',
        SLOGAN: 'MIEUX GARDER POUR MIEUX SERVIR',
        APP_LOCALISATION: '',
        APP_TOKEN_NAME: '_v4_',
        layout_name: 'layout_version',
        APP_PASS: 'SàFçNMCëÎBAïÎNWiÏCA=',
        COPYRIGHT: 'Logiciel plus',
        LANG: 'fr',
        APP_ASSET: 'bng',
        APP_CONTACT: '07 09 75 08 95 / 07 09 46 41 23',
        APP_MAIL: 'gbangbojb@gmail.com',
        APP_SITE: '',
        APP_COUNTRY: 'Côte d\'Ivoire',
        APP_PAYS_CODE: 'ci',
        APP_PAYS_ISO: 'CIV',
    },
};
