import {Routes, UrlMatchResult, UrlSegment} from "@angular/router";
import {MailBoxComponent} from "./imputation/mail-box.component";
import {MesImputationsComponent} from "./mes-imputations/mes-imputations.component";
import {AImputerComponent} from "./a-imputer/a-imputer.component";

/**
 * Reconnaît `imputation` ET `imputation/<uid>` avec UNE SEULE définition de
 * route, pour que l'ouverture ou la fermeture d'une conversation ne détruise
 * pas le composant.
 *
 * Deux routes distinctes pointant sur le même composant ne suffisent pas :
 * Angular ne réutilise une instance que si la configuration de route est la
 * même, et chaque aller-retour liste ↔ conversation rechargerait les trois
 * dossiers. Ici la configuration ne change pas, seul `uid` change — le
 * composant le reçoit par `paramMap`.
 */
export function imputationMatcher(segments: UrlSegment[]): UrlMatchResult | null {
    if (segments.length === 0 || segments[0].path !== 'imputation') return null;
    if (segments.length === 1) return {consumed: segments};
    if (segments.length === 2) return {consumed: segments, posParams: {uid: segments[1]}};
    return null;
}

export const gecRoutes: Routes = [
    {
        // Liste : /gec/imputation — conversation : /gec/imputation/<uid>
        matcher: imputationMatcher,
        component: MailBoxComponent,
        data: {
            title: 'Imputer',
            breadcrumb: 'Imputer'
        }
    },
    {
        path: 'a-imputer',
        component: AImputerComponent,
        data: {
            title: 'Documents à imputer',
            breadcrumb: 'Documents à imputer'
        }
    },
    {
        path: 'mes-imputations',
        component: MesImputationsComponent,
        data: {
            title: 'Mes imputations',
            breadcrumb: 'Mes imputations'
        }
    }
]
