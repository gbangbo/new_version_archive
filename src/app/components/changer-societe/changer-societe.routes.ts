import {Routes} from "@angular/router";
import {ChangerSocieteComponent} from "./changer-societe.component";

export const changerSociete: Routes = [
    {
        path: '',
        component: ChangerSocieteComponent,
        data: {
            title: 'Changer de société',
            breadcrumb: 'Changer de société'
        }
    }
];
