import {Injectable} from '@angular/core';
import {ActivatedRouteSnapshot, CanActivate, Router, RouterStateSnapshot} from '@angular/router';

import {LayoutService} from '../services/layout.service';
import {environment} from "../../../environments/environment";
import {Authorization} from "../../protect/authorization.service";
import {cheminDeRetour, parametresRetour} from "../../protect/retour-url";

@Injectable({
    providedIn: 'root'
})

export class AdminGuard implements CanActivate {

    constructor(private router: Router, private layoutService: LayoutService, private autor: Authorization,) {
    }

    canActivate(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): boolean {
        const user = this.autor.getInfosUsers();// JSON.parse(localStorage.getItem(environment.CONFIG.APP_TOKEN_NAME) || 'null');

        if (!user || !Object.keys(user).length) {
            // On garde l'adresse demandée : après la connexion, l'utilisateur
            // arrive là où le lien le menait, et non sur l'accueil.
            const retour = cheminDeRetour(state?.url);
            this.router.navigate(['/auth/connexion'], parametresRetour(retour));
            return false;
        }

        return true;
    }

}
