import {Language, Notification} from "../interface/header";

export const language: Language[] = [
    {
        id: 1,
        name: 'Français',
        code: 'fr',
        icon: 'fr',
        country_code: "FR",
        active: true
    },
    {
        id: 2,
        name: 'English',
        code: 'en',
        icon: 'us',
        country_code: "US",
    }
]

// Aucune notification pour le moment : le flux réel sera branché plus tard.
export const notification: Notification[] = []

export const profile = [
    {
        id: 1,
        title: 'Profil',
        icon: 'user',
        path: 'user/user-profile/1'
    },

    // {
    //     id: 3,
    //     title: 'Taskboard',
    //     icon: 'file-text',
    //     path: '/task'
    // },
    // {
    //     id: 4,
    //     title: 'Settings',
    //     icon: 'settings',
    //     path: '/settings'
    // }
]