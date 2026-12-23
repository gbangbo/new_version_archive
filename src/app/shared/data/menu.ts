import {BehaviorSubject} from "rxjs";
import {Menu} from "../interface/menu";

export const menuItems: Menu[] =
    [
        {
            main_title: "applications"
        },
        {
            title: 'Accueil',
            id: 'home',
            icon: 'home',
            type: 'link',
            path: '/accueil',
            bookmark: true,
            level: 1,
        },
        {
            title: 'Tableau de bord',
            id: 'dashboards',
            icon: 'widget',
            type: 'sub',
            active: false,
            level: 1,
            badge: false,
            badge_value: "13",
            badge_color: 'primary',
            children: [
                // {path: '/dashboard/accueil', title: 'Accueil', type: 'link'},
                // {path: '/dashboard/tableau-de-bord', title: 'Dashboards', type: 'link'},
                {path: '/dashboard/statistique', title: 'Statistiques', type: 'link'}
            ],
        },
        {
            title: 'Documents',
            id: 'file',
            icon: 'document',
            type: 'sub',
            active: false,
            level: 1,
            children: [
                {
                    path: '/documents/creer-un-document',
                    title: 'Ajouter un document',
                    type: 'link',
                    id: 'general-widgets'
                },
                {
                    path: '/documents/scan-document',
                    title: 'Scanner',
                    type: 'link',
                    id: 'chart-widgets'
                },
                {
                    path: '/documents/mes-documents',
                    title: 'Mes documents',
                    type: 'link',
                    id: 'chart-widgets'
                },
                {
                    path: '/documents/documents-envoyes',
                    title: 'Documents envoyés',
                    type: 'link',
                    id: 'chart-widgets'
                },
                {
                    path: '/documents/demandes-autorisation',
                    title: 'Demandes d\'autorisation',
                    type: 'link',
                    id: 'chart-widgets'
                },
                // {
                //     path: '/widgets/charts',
                //     title: 'Documents envoyés',
                //     type: 'link',
                //     id: 'chart-widgets'
                // },
                // {
                //     path: '/widgets/charts',
                //     title: 'Documents validés',
                //     type: 'link',
                //     id: 'chart-widgets'
                // },
                // {
                //     path: '/widgets/charts',
                //     title: 'Autorisation',
                //     type: 'link',
                //     id: 'chart-widgets'
                // },
                // {
                //     path: '/widgets/charts',
                //     title: 'Historique des autorisations',
                //     type: 'link',
                //     id: 'chart-widgets'
                // },
            ],
        },
        {
            title: 'Importer',
            id: 'import',
            icon: 'import',
            type: 'sub',
            active: false,
            level: 1,
            children: [
                {
                    path: '/importer/recuperer-pdf',
                    title: 'Excel : récupérer PDF',
                    type: 'link'
                },
                {
                    path: '/importer/pdf-depuis-dossier',
                    title: 'Excel : PDFs depuis dossiers',
                    type: 'link'
                },
                {
                    path: '/importer/repertoire',
                    title: 'Excel : Dossier local pdf',
                    type: 'link'
                }
            ],
        },
        {
            title: 'Rechercher un document',
            id: 'search',
            icon: 'search',
            type: 'link',
            path: 'recherche/trouver-un-document',
            bookmark: true,
            level: 1,
        },
        {
            title: 'Journal des opérations',
            id: 'journal',
            icon: 'reports',
            type: 'link',
            path: '/journal',
            level: 1,
        },
        {
            title: 'Changer de société',
            id: 'mail-box',
            icon: 'change',
            type: 'link',
            path: '/changer-societe',
            badge: false,
            badge_color: 'danger',
            badge_value: "0",
            level: 1,
        },
        {
            main_title: "GEC"
        },
        {
            title: 'Imputation',
            id: 'mail-box',
            icon: 'button',
            type: 'sub',
            active: false,
            level: 1,
            badge: false,
            badge_value: "New",
            badge_color: "success",
            children: [
                {
                    path: '/gec/imputation',
                    title: 'Imputer',
                    type: 'link'
                },
                {
                    path: '/gec/a-imputer',
                    title: 'Documents à imputer',
                    type: 'link'
                },
                {
                    path: '/gec/mes-imputations',
                    title: 'Mes imputations',
                    type: 'link'
                }
            ],
        },
        // {
        //     main_title: "GED"
        // },
        // {
        //     title: 'Imputation',
        //     id: 'mail-box',
        //     icon: 'button',
        //     type: 'sub',
        //     active: false,
        //     level: 1,
        //     badge: false,
        //     badge_value: "New",
        //     badge_color: "success",
        //     children: [
        //         {
        //             path: '/gec/imputation',
        //             title: 'Imputer',
        //             type: 'link'
        //         },
        //         {
        //             path: '/gec/mes-imputations',
        //             title: 'Mes imputations',
        //             type: 'link'
        //         }
        //     ],
        // },
        {
            main_title: "RH"
        },
        {
            title: 'Entité',
            id: 'building',
            icon: 'building',
            type: 'sub',
            active: false,
            level: 1,
            badge: false,
            badge_value: "New",
            badge_color: "success",
            children: [
                {
                    path: '/entites/societe',
                    title: 'Société',
                    type: 'link'
                },
                // {
                //     path: '/entites/direction',
                //     title: 'Direction',
                //     type: 'link'
                // },
                // {
                //     path: '/entites/departement',
                //     title: 'Département',
                //     type: 'link'
                // },
                // {
                //     path: '/entites/services',
                //     title: 'Services',
                //     type: 'link'
                // },
                {
                    path: '/entites/organigramme',
                    title: 'Organigramme',
                    type: 'link'
                },
                {
                    path: '/entites/qualification',
                    title: 'Qualification',
                    type: 'link'
                }
            ],
        },
        {
            title: 'Gestion des accès',
            id: 'users',
            icon: 'user',
            type: 'sub',
            active: false,
            level: 1,
            children: [
                {
                    path: '/user/fonction',
                    title: 'Fonction',
                    type: 'link'
                },
                // {
                //     path: '/user/add-user',
                //     title: 'Personnel',
                //     type: 'link'
                // },
                {
                    path: '/user/carriere-personnele',
                    title: 'Personnel & Carrière',
                    type: 'link'
                },
                {
                    path: '/user/user-list',
                    title: 'Compte',
                    type: 'link',
                    badge: false,
                    badge_value: 'New',
                    badge_color: 'success'
                },
                {
                    path: '/user/nomination',
                    title: 'Nomination',
                    type: 'link',
                    badge: false,
                    badge_value: 'New',
                    badge_color: 'success'
                },
                {
                    path: '/user/role-menu',
                    title: 'Rôle & menus',
                    type: 'link',
                    badge: false,
                    badge_value: 'New',
                    badge_color: 'success'
                },
                {
                    path: '/user/role-permission',
                    title: 'Rôle & permissions',
                    type: 'link',
                    badge: false,
                    badge_value: 'New',
                    badge_color: 'success'
                },
                // {
                //     path: '/user/roles-permission',
                //     title: 'roles_and_permission',
                //     type: 'link',
                //     badge: false,
                //     badge_value: 'New',
                //     badge_color: 'success'
                // },
                {
                    path: '/user/acces-societe',
                    title: 'Accès société',
                    type: 'link'
                },
                {
                    path: '/user/acces-services',
                    title: 'Accès services',
                    type: 'link'
                },
            ],
        },
        {
            title: 'Absences',
            id: 'rh',
            icon: 'editors',
            type: 'sub',
            active: false,
            level: 1,
            children: [

                // {
                //     path: '/rh/interim',
                //     title: 'Intérim',
                //     type: 'link',
                //     id: 'chart-widgets'
                // },
                {
                    path: '/rh/type-absence',
                    title: `Type d'absence`,
                    type: 'link',
                    id: 'chart-widgets'
                },
                {
                    path: '/rh/absence',
                    title: 'Absence',
                    type: 'link',
                    id: 'general-widgets'
                },
                {
                    path: '/rh/valider-absence',
                    title: 'Valider',
                    type: 'link',
                    id: 'general-widgets'
                },
                {
                    path: '/rh/planification',
                    title: 'Planification',
                    type: 'link',
                    id: 'general-widgets'
                }
            ],
        },
        {
            title: 'Document du personnel',
            id: 'Doc-perso',
            icon: 'folder',
            type: 'sub',
            active: false,
            level: 1,
            children: [
                {
                    path: '/rh/doc-personnel',
                    title: `Ajouter un doc`,
                    type: 'link',
                    id: 'chart-widgets'
                },
                {
                    path: '/rh/doc-perso-liste',
                    title: 'Liste des docs',
                    type: 'link',
                    id: 'general-widgets'
                }
            ],
        },

        // {
        //     title: 'Trouver un document',
        //     id: 'search',
        //     icon: 'search',
        //     type: 'link',
        //     path: 'recherche/trouver-un-document',
        //     bookmark: true,
        //     level: 1,
        // },
        // {
        //     title: 'Dépôt d\'archives',
        //     icon: 'archive',
        //     id: 'archive',
        //     type: 'sub',
        //     active: false,
        //     level: 1,
        //     children: [
        //         {
        //             path: '/category',
        //             title: 'Bordereaux de versement',
        //             id: 'category',
        //             type: 'link',
        //         },
        //         {
        //             path: '/cart',
        //             title: 'Valider un borderaux',
        //             type: 'link',
        //             id: 'cart'
        //         },
        //         {
        //             path: '/wishlist',
        //             title: 'Archivage physique',
        //             type: 'link',
        //             id: 'wishlist'
        //         },
        //         {path: '/checkout', title: 'Bordereaux de destruction', type: 'link', id: 'checkout'},
        //         {
        //             path: '/review',
        //             title: 'Mes bordereaux',
        //             type: 'link',
        //             badge: false,
        //             badge_color: 'success',
        //             badge_value: "New",
        //             id: 'review'
        //         }
        //     ],
        // },
        // {
        //     title: 'Prêt de document',
        //     id: 'chat',
        //     icon: 'chat',
        //     type: 'sub',
        //     active: false,
        //     level: 1,
        //     children: [
        //         {path: '/chat/private-chat', title: 'Document Prêtés', type: 'link'}
        //     ],
        // },
        // {
        //     title: 'Validation',
        //     id: 'mail-box',
        //     icon: 'validation',
        //     type: 'link',
        //     path: '/mail-box',
        //     badge: true,
        //     badge_color: 'success',
        //     badge_value: "0",
        //     level: 1,
        // },

        {
            main_title: "Actualité"
        },
        {
            title: 'Flash Info',
            id: 'faq',
            icon: 'faq',
            type: 'link',
            path: '/flash-infos',
            badge: false,
            badge_color: 'danger',
            badge_value: "0",
            level: 1,
        },
        {
            main_title: "Paramétrages"
        },

        {
            title: 'Records Management',
            id: 'cogs',
            icon: 'cogs',
            type: 'sub',
            active: false,
            level: 1,
            badge: false,
            badge_value: "New",
            badge_color: "success",
            children: [
                {
                    path: '/records-management/categorie',
                    title: 'Série',
                    type: 'link'
                },
                {
                    path: '/records-management/type-de-document',
                    title: 'Inventaire et calendrier de conservation',
                    type: 'link'
                },
                {
                    path: '/records-management/plan-de-classement',
                    title: 'Plan de classement',
                    type: 'link'
                },
                {
                    path: '/records-management/procedure-versement',
                    title: 'Procédure de versement',
                    type: 'link'
                },
                {
                    path: '/records-management/procedure-elimination',
                    title: 'Procédure d\'élimination',
                    type: 'link'
                },
                // {
                //     path: '/records-management/workflow',
                //     title: 'Workflow',
                //     type: 'link'
                // },
                {
                    path: '/records-management/site-rayon-boite',
                    title: 'Site, Rayons & Boîte',
                    type: 'link'
                },
                {
                    path: '/records-management/consigne-priorite',
                    title: 'Consigne & Priorité',
                    type: 'link'
                },
                {
                    path: '/records-management/expediteur',
                    title: 'Expéd. des courriers',
                    type: 'link'
                },
                // {
                //     path: '/entites/qualification',
                //     title: 'Sous-prefecture',
                //     type: 'link'
                // }
            ],
        },
        {
            title: 'Interopérabilité',
            id: 'sample-page',
            icon: 'social',
            type: 'sub',
            active: false,
            level: 1,
            badge: false,
            badge_value: "New",
            badge_color: "success",
            children: [
                {
                    path: '/interoperabilite/com-via-api',
                    title: 'Communication via API',
                    type: 'link'
                },
                {
                    path: '/interoperabilite/execution-sql',
                    title: 'Exécution SQL',
                    type: 'link'
                }
            ],
        },
        {
        title: 'Menu',
        id: 'sample-page',
        icon: 'sample-page',
        type: 'sub',
        active: false,
        level: 1,
        badge: false,
        badge_value: "New",
        badge_color: "success",
        children: [
            {
                path: '/menu/onglet',
                title: 'Onglet',
                type: 'link'
            },
            {
                path: '/menu/type-objet',
                title: 'Actions',
                type: 'link'
            },
            {
                path: '/menu/actions-par-menu',
                title: 'Actions par menu',
                type: 'link'
            }
        ],
    },

        // {
        //     title: 'GeD',
        //     id: 'ged',
        //     icon: 'ged',
        //     type: 'sub',
        //     active: false,
        //     level: 1,
        //     badge: false,
        //     badge_value: "New",
        //     badge_color: "success",
        //     children: [
        //         {
        //             path: '/entites/societe',
        //             title: 'Suivi de document',
        //             type: 'link'
        //         },
        //         {
        //             path: '/entites/direction',
        //             title: 'Expression de besoin',
        //             type: 'link'
        //         },
        //         {
        //             path: '/entites/direction',
        //             title: 'Article',
        //             type: 'link'
        //         }
        //     ],
        // },
        {
            title: 'Gestion des notifications',
            id: 'notification',
            icon: 'notification',
            type: 'sub',
            active: false,
            level: 1,
            badge: false,
            badge_value: "New",
            badge_color: "success",
            children: [
                {
                    path: '/notification/parametres-email',
                    title: "Paramètres d'envoi",
                    type: 'link'
                },
                {
                    path: '/notification/types-rappel',
                    title: 'Types de rappel',
                    type: 'link'
                },
                {
                    path: '/notification/regles-rappel',
                    title: 'Règles de rappel',
                    type: 'link'
                },
                {
                    path: '/notification/rappels-envoyes',
                    title: 'Rappels envoyés',
                    type: 'link'
                }
            ],
        },


        // {
        //     path: '/support-ticket',
        //     id: 'support-ticket',
        //     title: 'support_ticket',
        //     icon: 'support-tickets',
        //     active: false,
        //     level: 1,
        //     type: 'link',
        // },
    ]

export const items = new BehaviorSubject<Menu[]>(menuItems);
