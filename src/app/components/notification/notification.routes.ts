import {Routes} from "@angular/router";

import {ParametresEmailComponent} from "./parametres-email/parametres-email.component";
import {TypesRappelComponent} from "./types-rappel/types-rappel.component";
import {ReglesRappelComponent} from "./regles-rappel/regles-rappel.component";
import {RappelsEnvoyesComponent} from "./rappels-envoyes/rappels-envoyes.component";

export const notification: Routes = [
    {
        path: '',
        redirectTo: 'parametres-email',
        pathMatch: 'full'
    },
    {
        path: 'parametres-email',
        component: ParametresEmailComponent,
        data: {
            title: "Paramètres d'envoi",
            breadcrumb: "Paramètres d'envoi"
        }
    },
    {
        path: 'types-rappel',
        component: TypesRappelComponent,
        data: {
            title: 'Types de rappel',
            breadcrumb: 'Types de rappel'
        }
    },
    {
        path: 'regles-rappel',
        component: ReglesRappelComponent,
        data: {
            title: 'Règles de rappel',
            breadcrumb: 'Règles de rappel'
        }
    },
    {
        path: 'rappels-envoyes',
        component: RappelsEnvoyesComponent,
        data: {
            title: 'Rappels envoyés',
            breadcrumb: 'Rappels envoyés'
        }
    }
]
