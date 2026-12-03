import {Routes} from "@angular/router";

import {UserProfileComponent} from "./user-profile/user-profile.component";

import {AddUserComponent} from "./add-user/add-user.component";
import {UserListComponent} from "./user-list/user-list.component";
import {RolesPermissionComponent} from "./roles-permission/roles-permission.component";
import {CarrierePersonnelComponent} from "./carriere-personnel/carriere-personnel.component";
import {FonctionPosteComponent} from "./fonction-poste/fonction-poste.component";
import {NominationComponent} from "./nomination/nomination.component";
import {RolesMenuComponent} from "./roles-menu/roles-menu.component";
import {AccesSocieteComponent} from "./acces-societe/acces-societe.component";
import {AccesServicesComponent} from "./acces-services/acces-services.component";

export const users: Routes = [
    {
        path: 'add-user',
        component: AddUserComponent,
        data: {
            title: 'Personnel',
            breadcrumb: 'Personnel'
        }
    },
    {
        path: 'carriere-personnele',
        component: CarrierePersonnelComponent,
        data: {
            title: 'Personnel & Carrière',
            breadcrumb: 'Personnel & Carrière'
        }
    },
    {
        path: 'user-profile/:id',
        component: UserProfileComponent,
        data: {
            title: 'Profil utilisateur',
            breadcrumb: 'Profil utilisateur'
        }
    },
    {
        path: 'user-list',
        component: UserListComponent,
        data: {
            title: 'User List',
            breadcrumb: 'User List'
        }
    },
    {
        path: 'role-permission',
        component: RolesPermissionComponent,
        data: {
            title: 'Rôles & Permission',
            breadcrumb: 'Rôles & Permissions'
        }
    },
    {
        path: 'role-menu',
        component: RolesMenuComponent,
        data: {
            title: 'Rôles & menus',
            breadcrumb: 'Rôles & menus'
        }
    },
    {
        path: 'fonction',
        component: FonctionPosteComponent,
        data: {
            title: 'Fonction',
            breadcrumb: 'Fonction'
        }
    },
    {
        path: 'acces-societe',
        component: AccesSocieteComponent,
        data: {
            title: 'Accès société',
            breadcrumb: 'Accès société'
        }
    },
    {
        path: 'acces-services',
        component: AccesServicesComponent,
        data: {
            title: 'Accès services',
            breadcrumb: 'Accès services'
        }
    },
    {
        path: 'nomination',
        component: NominationComponent,
        data: {
            title: 'Nomination',
            breadcrumb: 'Nomination'
        }
    }
]
