import {Component, OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {NzToolTipModule} from 'ng-zorro-antd/tooltip';
import Swal from 'sweetalert2';

import {CardComponent} from '../../../shared/components/ui/card/card.component';
import {FeatherIconComponent} from '../../../shared/components/ui/feather-icon/feather-icon.component';
import {Authorization} from '../../../protect/authorization.service';
import {HttpService} from '../../../core/http.service';
import {environment} from '../../../../environments/environment';

interface Compte {
    uid: string;
    nom: string;
    email: string;
    role: string;
    service: string;
    actif: boolean;
}

/**
 * Un seul type de nœud pour les deux étages de l'arbre : la société, qui n'est
 * pas une permission mais un rangement, et le service, qui en est une.
 * `idsociete` suit le service jusqu'au POST, qui en a besoin.
 */
interface Noeud {
    uid: string;
    /** Identifiant numérique, qu'une permission peut porter à la place de l'uid. */
    id: string;
    libelle: string;
    code: string;
    type: 'societe' | 'service';
    idsociete: string;
    enfants: Noeud[];
}

/** Un service accordé à un compte, tel que l'onglet « déjà attribués » le montre. */
interface Accorde {
    service: Noeud;
    /** La société qui porte le service, pour situer un libellé ambigu. */
    societe: string;
    /** uid de la ligne de permission : c'est elle que le retrait supprime. */
    ligne: string;
    /** Une permission active ouvre l'accès — et ne peut pas être supprimée. */
    active: boolean;
}

interface Attribution {
    compte: Compte;
    services: Accorde[];
}

/**
 * ══ ACCÈS SERVICES ══════════════════════════════════════════════════════════
 *
 * Les comptes à gauche, et à droite **toutes les sociétés**, chacune déroulant
 * son organigramme : société ▸ direction ▸ service ▸ … jusqu'à la dernière
 * feuille. On coche les services dont le compte peut consulter les documents.
 *
 * Cocher la ligne d'une société coche tous ses services : la société est un
 * rangement, pas une permission — rien n'est posté pour elle.
 *
 * Endpoints :
 *   GET  auth/:liste-des-comptes?idsociete=&idpersonnel=        → les comptes
 *   GET  auth/:savesociete?code_societe=                        → l'arbre des sociétés
 *   GET  auth/:save-service-organigramme?societe=<uid>&niveau=  → l'organigramme d'UNE société
 *   GET  api/:permission-docs?idsociete=&idpermission=
 *            &iduser_permission=&idservice_permission=          → les accès du compte
 *   POST api/:permission-docs                                   → 1 créer, 3 supprimer
 *
 * L'organigramme se demande société par société : autant d'appels que de
 * sociétés, lancés ensemble au chargement de l'écran.
 *
 * Trame du POST, telle que l'API la déclare :
 *   action            1 créer, 2 modifier, 3 supprimer, 4 activer/désactiver
 *   idpermissiondocs  uid de la ligne — requis pour 2, 3 et 4
 *   idsociete, iduser_permission, idservice_permission
 *   active_permission requis pour 1 et 4
 *
 * `idpermissiondocs` est l'`uid` de premier niveau de la ligne renvoyée par le
 * GET. Avant une suppression, la ligne est relue pour le seul couple
 * (compte, service) au cas où elle n'ait pas été retenue au chargement.
 */
@Component({
    selector: 'app-acces-services',
    imports: [CommonModule, FormsModule, NzToolTipModule, CardComponent, FeatherIconComponent],
    templateUrl: './acces-services.component.html',
    styleUrl: './acces-services.component.scss',
})
export class AccesServicesComponent implements OnInit {

    private users: any = {};

    isloadingComptes = false;
    isloadingServices = false;
    isloadingAcces = false;
    isSaving = false;
    erreur = '';

    // ── Volet gauche ─────────────────────────────────────────
    comptes: Compte[] = [];
    rechercheCompte = '';
    compteSelectionne: Compte | null = null;

    // ── Volet droit ──────────────────────────────────────────
    arbre: Noeud[] = [];
    rechercheService = '';

    /** uid des nœuds repliés. Tout est déplié au départ : on vient cocher. */
    private replies = new Set<string>();
    /** Repli de la ligne chapeau, qui porte tout l'arbre. */
    racineRepliee = false;

    /** uid des services cochés pour le compte courant. */
    coches = new Set<string>();
    /** L'état au chargement : c'est lui qui donne la différence à poster. */
    private initial = new Set<string>();
    /**
     * uid de service → uid de la ligne de permission qui l'accorde. Retenu au
     * chargement : une suppression porte sur la ligne, pas sur le service.
     */
    private lignePermission = new Map<string, {uid: string; active: boolean}>();
    /**
     * Résolue quand l'arbre des sociétés et de leurs services est chargé.
     * Les accès d'un compte ne peuvent être rapprochés qu'ensuite : c'est la
     * liste des services connus qui permet de reconnaître, dans la réponse du
     * serveur, ce qui est un uid de service.
     */
    private arbrePret: Promise<void> = Promise.resolve();

    // ── Onglets ───────────────────────────────────────
    /** 'comptes' : on attribue. 'attribues' : on voit ce qui l'est déjà. */
    vue: 'comptes' | 'attribues' = 'comptes';

    isloadingAttributions = false;
    /** Ce qui est accordé, tous comptes confondus. */
    attributions: Attribution[] = [];
    /**
     * La liste affichée. C'est un champ et non un getter : un getter qui
     * reconstruit ses objets à chaque détection de changement rend les boutons
     * de la liste incliquables.
     */
    attributionsFiltrees: Attribution[] = [];
    rechercheAttribution = '';
    /** Déjà lu une fois : on ne recharge qu'après un changement. */
    private attributionsChargees = false;
    /** `compte|service` du retrait en cours, pour l'indicateur de la ligne. */
    private retraitEnCours = '';

    constructor(private autor: Authorization, private httService: HttpService) {
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.chargerComptes();
        this.arbrePret = this.chargerArbre();
    }

    private get idsociete(): string {
        return this.users?.datasociete?.uid || this.users?.uidsociete || '';
    }

    private get token(): string {
        return this.users?.access_token || '';
    }

    // ── Chargement ───────────────────────────────────────────

    chargerComptes(): void {
        this.isloadingComptes = true;
        this.httService.getData(
            `${environment.api_url}auth/:liste-des-comptes?idsociete=${this.idsociete}&idpersonnel=`,
            false, this.token
        ).toPromise()
            .then((res: any) => {
                this.isloadingComptes = false;
                if (!(res?.body?.status || res?.body?.success)) return;

                this.comptes = (res.body.data || []).map((e: any) => ({
                    // L'identifiant attendu par l'API est celui du COMPTE, pas
                    // celui du personnel : `datausers` quand la réponse le porte.
                    uid: e?.datausers?.uid || e?.uid || '',
                    nom: `${e?.datapersonnel?.nom || ''} ${e?.datapersonnel?.prenom || ''}`.trim(),
                    email: e?.datapersonnel?.emailAgent || e?.email || '',
                    role: e?.datarole?.libelle_role || e?.datausers?.dataroles?.libelle_role || '',
                    service: e?.datausers?.dataservice?.libelle || '',
                    actif: e?.is_active !== false,
                })).filter((c: Compte) => c.uid);
            })
            .catch(() => {
                this.isloadingComptes = false;
                this.erreur = 'Chargement des comptes impossible.';
            });
    }

    /**
     * L'arbre complet : d'abord les sociétés (elles-mêmes hiérarchisées, une
     * maison mère et ses filiales), puis l'organigramme de chacune, demandé en
     * parallèle. Une société dont l'organigramme échoue reste affichée, vide :
     * la masquer laisserait croire qu'elle n'existe pas.
     */
    async chargerArbre(): Promise<void> {
        this.isloadingServices = true;
        try {
            const res: any = await this.httService.getData(
                `${environment.api_url}auth/:savesociete?code_societe=`,
                false, this.token
            ).toPromise();

            if (!(res?.body?.status || res?.body?.success)) {
                this.isloadingServices = false;
                return;
            }

            const societes = this.mapperSocietes(res.body.data || []);
            const plates = this.aplatir(societes).filter(n => n.type === 'societe');

            const organigrammes = await Promise.all(
                plates.map(s => this.chargerOrganigramme(s.uid))
            );

            plates.forEach((s, i) => {
                // Les services d'abord, les filiales ensuite : ce qui se coche
                // vient avant ce qui se déroule.
                s.enfants = [...organigrammes[i], ...s.enfants];
            });

            this.arbre = societes;
        } catch {
            this.erreur = 'Chargement des sociétés impossible.';
        }
        this.isloadingServices = false;
    }

    /** Les sociétés : `children` porte les filiales, `lft` donne l'ordre. */
    private mapperSocietes(data: any[]): Noeud[] {
        return (data || [])
            .sort((a, b) => Number(a?.lft ?? 0) - Number(b?.lft ?? 0))
            .map(e => ({
                uid: e?.uid || '',
                id: e?.id != null ? String(e.id) : '',
                libelle: e?.raison_sociale || e?.libelle || '',
                code: e?.code_societe || '',
                type: 'societe' as const,
                idsociete: e?.uid || '',
                enfants: e?.children?.length ? this.mapperSocietes(e.children) : [],
            }))
            .filter(s => s.uid);
    }

    private chargerOrganigramme(idsociete: string): Promise<Noeud[]> {
        return this.httService.getData(
            `${environment.api_url}auth/:save-service-organigramme?societe=${idsociete}&niveau=`,
            false, this.token
        ).toPromise()
            .then((res: any) => (res?.body?.status || res?.body?.success)
                ? this.mapperServices(res.body.data || [], idsociete)
                : [])
            .catch(() => []);
    }

    /** L'organigramme arrive déjà imbriqué : `libelle` + `children`. */
    private mapperServices(data: any[], idsociete: string): Noeud[] {
        return (data || []).map(e => ({
            uid: e?.uid || '',
            id: e?.id != null ? String(e.id) : '',
            libelle: e?.libelle || e?.libelle_service || '',
            code: e?.code || e?.code_service || '',
            type: 'service' as const,
            idsociete,
            enfants: e?.children?.length ? this.mapperServices(e.children, idsociete) : [],
        })).filter(s => s.uid);
    }

    // ── Sélection d'un compte ────────────────────────────────

    choisirCompte(compte: Compte): void {
        if (this.compteSelectionne?.uid === compte.uid) return;

        if (this.modifie) {
            Swal.fire({
                title: 'Modifications non enregistrées',
                text: 'Changer de compte abandonnera les cases que vous venez de cocher.',
                icon: 'warning',
                showCancelButton: true,
                confirmButtonText: 'Changer quand même',
                cancelButtonText: 'Rester',
                confirmButtonColor: '#00366e',
                cancelButtonColor: '#94A3B8',
                reverseButtons: true,
            }).then(r => {
                if (r.isConfirmed) this.ouvrirCompte(compte);
            });
            return;
        }
        this.ouvrirCompte(compte);
    }

    private ouvrirCompte(compte: Compte): void {
        this.compteSelectionne = compte;
        this.coches.clear();
        this.initial.clear();
        this.lignePermission.clear();
        this.chargerAcces(compte);
    }

    /**
     * Les services déjà accordés au compte, toutes sociétés confondues :
     * `idsociete` est laissé vide, sans quoi on ne verrait que ceux de la
     * société connectée alors que l'écran les présente toutes.
     *
     * La forme de la réponse n'étant pas documentée, l'uid du service est
     * cherché aux endroits plausibles plutôt qu'imposé : un champ qui changerait
     * de nom laisserait sinon l'écran vide sans rien signaler.
     */
    /**
     * Les services déjà accordés au compte, qui pré-cochent les cases.
     *
     * Deux précautions, parce que ni le filtrage ni la forme de la réponse ne
     * sont garantis :
     *  - la question est posée **société par société**. Un `idsociete` vide
     *    n'a rien rendu, alors que le compte avait bien des services ;
     *  - la réponse est parcourue en profondeur et l'on retient toute chaîne
     *    qui est l'uid d'un service connu, quel que soit le champ qui la
     *    porte (`idservice_permission`, `dataservice.uid`, autre). Un nom de
     *    champ inattendu laissait sinon l'écran à 0 sans rien signaler.
     */
    private async chargerAcces(compte: Compte): Promise<void> {
        this.isloadingAcces = true;
        await this.arbrePret;

        // Le compte a pu changer pendant le chargement de l'arbre.
        if (this.compteSelectionne?.uid !== compte.uid) return;

        const societes = this.aplatir(this.arbre).filter(n => n.type === 'societe');
        const cibles = societes.length ? societes.map(s => s.uid) : [this.idsociete];

        try {
            const reponses = await Promise.all(
                cibles.map(idsociete => this.lirePermissions(idsociete, compte.uid)));

            if (this.compteSelectionne?.uid !== compte.uid) return;

            const recues = reponses.reduce((n, data) =>
                n + (Array.isArray(data) ? data.length : (data ? 1 : 0)), 0);
            reponses.forEach(data => this.retenirAcces(data));

            // Un écart entre ce que le serveur renvoie et ce que l'écran sait
            // reconnaître ne doit pas passer pour « aucun accès » : sans ce
            // message, la case reste vide sans que personne sache pourquoi.
            if (recues && !this.coches.size) {
                this.erreur = `Le serveur a renvoyé ${recues} permission(s) pour ce compte, `
                    + `mais aucune ne désigne un service connu de l'organigramme.`;
            }
        } catch {
            this.erreur = "Chargement des accès du compte impossible.";
        }

        this.isloadingAcces = false;
    }

    /** Une lecture des permissions, filtrée ou non sur un compte, sur un service. */
    private lirePermissions(idsociete: string, iduser: string, idservice = ''): Promise<any> {
        return this.httService.getData(
            `${environment.api_url}api/:permission-docs?idsociete=${idsociete}`
            + `&idpermission=&iduser_permission=${iduser}&idservice_permission=${idservice}`,
            false, this.token
        ).toPromise()
            .then((res: any) => (res?.body?.status || res?.body?.success) ? res.body.data : null)
            .catch(() => null);
    }

    /**
     * Ce que chaque ligne de permission désigne : le service accordé, le
     * compte, et l'identifiant de la ligne.
     *
     * La ligne telle que le serveur l'envoie :
     *   { id, uid_societe, user_permission: {…}, uid_service_permission: {…} }
     *
     * Les champs sont lus nommément, et non cherchés au jugé : `user_permission`
     * contient tout le profil du compte, dont son `dataservice` — son service
     * d'affectation, qui n'est pas un accès accordé. Le prendre pour tel
     * cochait une case que personne n'avait donnée.
     *
     * Un parcours en profondeur reste en dernier recours, pour une ligne dont
     * aucun de ces champs ne serait reconnu.
     */
    private analyserLignes(data: any)
        : {ligne: string; active: boolean; services: string[]; comptes: string[]}[] {
        const rows: any[] = Array.isArray(data) ? data : (data ? [data] : []);
        if (!rows.length) return [];

        const services = new Map<string, string>();
        this.tousLesServices().forEach(s => {
            if (s.uid) services.set(s.uid, s.uid);
            if (s.id) services.set(s.id, s.uid);
        });
        if (!services.size) return [];
        const comptes = new Set(this.comptes.map(c => c.uid));

        /** Un champ qui désigne un service : son uid, son id, ou l'objet entier. */
        const versService = (valeur: any): string => {
            if (valeur == null) return '';
            if (typeof valeur === 'string' || typeof valeur === 'number') {
                return services.get(String(valeur)) || '';
            }
            if (typeof valeur !== 'object') return '';
            return services.get(String(valeur.uid ?? ''))
                || services.get(String(valeur.id ?? '')) || '';
        };

        const versCompte = (valeur: any): string => {
            if (valeur == null) return '';
            const uid = (typeof valeur === 'object') ? valeur.uid : valeur;
            return typeof uid === 'string' && comptes.has(uid) ? uid : '';
        };

        return rows.map(row => {
            const service = versService(row?.uid_service_permission)
                || versService(row?.idservice_permission)
                || versService(row?.dataservice_permission);
            const compte = versCompte(row?.user_permission)
                || versCompte(row?.iduser_permission)
                || versCompte(row?.datauser_permission);
            const ligne = this.uidDeLigne(row, services, comptes);
            // Absent de la réponse, l'état est tenu pour actif : c'est le cas
            // d'une permission qui vient d'être créée.
            const active = row?.active_permission !== false;

            if (service) return {ligne, active, services: [service], comptes: compte ? [compte] : []};

            // Rien de reconnu aux champs attendus : on fouille la ligne.
            return {ligne, active, ...this.fouiller(row, services, comptes)};
        });
    }

    /** Dernier recours : toute valeur qui est un service ou un compte connu. */
    private fouiller(row: any, services: Map<string, string>, comptes: Set<string>)
        : { services: string[]; comptes: string[] } {
        const trouvesS = new Set<string>();
        const trouvesC = new Set<string>();

        const parcourir = (noeud: any): void => {
            if (!noeud || typeof noeud !== 'object') return;
            if (Array.isArray(noeud)) {
                noeud.forEach(parcourir);
                return;
            }
            Object.values(noeud).forEach((valeur: any) => {
                if (typeof valeur === 'string' || typeof valeur === 'number') {
                    const service = services.get(String(valeur));
                    if (service) trouvesS.add(service);
                    if (comptes.has(String(valeur))) trouvesC.add(String(valeur));
                } else if (valeur && typeof valeur === 'object') {
                    parcourir(valeur);
                }
            });
        };
        parcourir(row);

        return {services: [...trouvesS], comptes: [...trouvesC]};
    }

    /**
     * L'identifiant de la ligne de permission — ce que le POST appelle
     * `idpermissiondocs` et exige pour supprimer.
     *
     * La lecture renvoie `id` (un entier) et pas d'`uid` de ligne : `uid_societe`,
     * `user_permission.uid` et `uid_service_permission.uid` désignent autre chose.
     * On prend donc l'uid de la ligne s'il apparaît un jour, et son `id` sinon.
     */
    private uidDeLigne(row: any, services: Map<string, string>, comptes: Set<string>): string {
        if (!row || typeof row !== 'object') return '';

        // `uid` au premier niveau de la ligne : c'est lui que le serveur attend
        // comme `idpermissiondocs`. Les uid imbriqués désignent la société, le
        // compte ou le service, jamais la permission.
        if (typeof row['uid'] === 'string' && row['uid']) return row['uid'];

        const utilisable = (v: any) => typeof v === 'string' && !!v
            && !services.has(v) && !comptes.has(v);

        for (const cle of ['uid', 'uuid', 'uid_permission', 'uidpermission',
            'uid_permission_docs', 'uid_permissiondocs', 'idpermissiondocs', 'idpermission']) {
            if (utilisable(row[cle])) return row[cle];
        }

        // Sous un autre nom : tout uid de la ligne qui ne désigne ni un
        // service, ni un compte, ni une société ne peut être que la permission.
        const societes = new Set(this.aplatir(this.arbre)
            .filter(n => n.type === 'societe').map(n => n.uid));
        const formeUid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        for (const valeur of Object.values(row)) {
            if (typeof valeur !== 'string' || !formeUid.test(valeur)) continue;
            if (services.has(valeur) || comptes.has(valeur) || societes.has(valeur)) continue;
            return valeur;
        }

        // Faute d'uid, l'identifiant numérique de la ligne : c'est tout ce que
        // la lecture donne aujourd'hui, et le serveur dira s'il s'en contente.
        if (typeof row['id'] === 'string' || typeof row['id'] === 'number') {
            return String(row['id']);
        }
        return '';
    }

    /**
     * Coche les services que la réponse accorde, et retient leur ligne.
     *
     * Une permission désactivée n'ouvre rien : sa case reste vide. Sa ligne
     * est tout de même retenue — recocher le service la réactivera au lieu
     * d'en créer une seconde.
     */
    private retenirAcces(data: any): void {
        this.analyserLignes(data).forEach(l => l.services.forEach(service => {
            if (l.active) {
                this.coches.add(service);
                this.initial.add(service);
            }
            if (l.ligne) this.lignePermission.set(service, {uid: l.ligne, active: l.active});
        }));
    }

    // ── Cases à cocher ───────────────────────────────────────
    // Seul un service se coche : une société n'est pas une permission, sa case
    // coche ou décoche les services qu'elle contient. Un nœud dont une partie
    // seulement de la descendance est cochée le montre par un tiret.

    estCoche(n: Noeud): boolean {
        if (n.type === 'service') return this.coches.has(n.uid);
        const services = this.servicesDe(n);
        return services.length > 0 && services.every(s => this.coches.has(s.uid));
    }

    estPartiel(n: Noeud): boolean {
        const services = this.servicesDe(n);
        if (!services.length) return false;
        const nb = services.filter(s => this.coches.has(s.uid)).length;
        if (n.type === 'societe') return nb > 0 && nb < services.length;
        // Un service dont seule une partie des sous-services est cochée.
        return !this.coches.has(n.uid) && nb > 0;
    }

    /**
     * Un clic sur la ligne : un service bascule seul — donner accès à une
     * direction n'ouvre pas ce qui en dépend —, une société bascule tous les
     * services qu'elle contient, faute de quoi sa ligne ne ferait rien.
     */
    basculer(n: Noeud): void {
        if (n.type === 'service') {
            this.coches.has(n.uid) ? this.coches.delete(n.uid) : this.coches.add(n.uid);
            return;
        }
        this.basculerLot(this.servicesDe(n));
    }

    /** Coche ou décoche un nœud ET toute sa descendance, d'un seul geste. */
    basculerBranche(n: Noeud, event: Event): void {
        event.stopPropagation();
        const lot = n.type === 'service'
            ? [n, ...this.descendants(n)].filter(d => d.type === 'service')
            : this.servicesDe(n);
        this.basculerLot(lot);
    }

    private basculerLot(lot: Noeud[]): void {
        if (!lot.length) return;
        const cible = !lot.every(d => this.coches.has(d.uid));
        lot.forEach(d => cible ? this.coches.add(d.uid) : this.coches.delete(d.uid));
    }

    /** Les services contenus dans un nœud, à toute profondeur. */
    private servicesDe(n: Noeud): Noeud[] {
        return this.descendants(n).filter(d => d.type === 'service');
    }

    private descendants(n: Noeud): Noeud[] {
        const out: Noeud[] = [];
        const parcourir = (liste: Noeud[]) => liste.forEach(e => {
            out.push(e);
            if (e.enfants.length) parcourir(e.enfants);
        });
        parcourir(n.enfants);
        return out;
    }

    private aplatir(liste: Noeud[]): Noeud[] {
        const out: Noeud[] = [];
        const parcourir = (l: Noeud[]) => l.forEach(e => {
            out.push(e);
            if (e.enfants.length) parcourir(e.enfants);
        });
        parcourir(liste);
        return out;
    }

    /** Tous les services de l'arbre, sociétés exclues. */
    private tousLesServices(): Noeud[] {
        return this.aplatir(this.arbre).filter(n => n.type === 'service');
    }

    toutCocher(): void {
        this.tousLesServices().forEach(s => this.coches.add(s.uid));
    }

    toutDecocher(): void {
        this.coches.clear();
    }

    get toutesCochees(): boolean {
        const plat = this.tousLesServices();
        return plat.length > 0 && plat.every(s => this.coches.has(s.uid));
    }

    get partiellementCochees(): boolean {
        return this.coches.size > 0 && !this.toutesCochees;
    }

    basculerToutes(): void {
        this.toutesCochees ? this.toutDecocher() : this.toutCocher();
    }

    get nbCoches(): number {
        return this.coches.size;
    }

    get nbServices(): number {
        return this.tousLesServices().length;
    }

    /** Y a-t-il quelque chose à enregistrer ? */
    get modifie(): boolean {
        if (!this.compteSelectionne) return false;
        if (this.coches.size !== this.initial.size) return true;
        for (const uid of this.coches) {
            if (!this.initial.has(uid)) return true;
        }
        return false;
    }

    // ── Repli des branches ───────────────────────────────────

    estReplie(n: Noeud): boolean {
        return this.replies.has(n.uid);
    }

    basculerRepli(n: Noeud, event: Event): void {
        event.stopPropagation();
        this.replies.has(n.uid) ? this.replies.delete(n.uid) : this.replies.add(n.uid);
    }

    /** Le compte de services cochés affiché en bout de ligne d'une société. */
    compteurDe(n: Noeud): string {
        const services = this.servicesDe(n);
        if (!services.length) return '0';
        return `${services.filter(s => this.coches.has(s.uid)).length}/${services.length}`;
    }

    // ── Recherche ────────────────────────────────────────────

    get comptesFiltres(): Compte[] {
        const q = this.rechercheCompte.trim().toLowerCase();
        if (!q) return this.comptes;
        return this.comptes.filter(c =>
            `${c.nom} ${c.email} ${c.role} ${c.service}`.toLowerCase().includes(q));
    }

    /** Filtre l'arbre en gardant les parents des correspondances. */
    get arbreFiltre(): Noeud[] {
        const q = this.rechercheService.trim().toLowerCase();
        if (!q) return this.arbre;

        const filtrer = (noeuds: Noeud[]): Noeud[] => {
            const out: Noeud[] = [];
            noeuds.forEach(n => {
                const enfants = filtrer(n.enfants);
                const correspond = `${n.libelle} ${n.code}`.toLowerCase().includes(q);
                if (correspond || enfants.length) {
                    out.push({...n, enfants: enfants.length ? enfants : n.enfants});
                }
            });
            return out;
        };
        return filtrer(this.arbre);
    }

    initiales(nom: string): string {
        const mots = (nom || '').trim().split(/\s+/).filter(Boolean);
        if (!mots.length) return '?';
        return (mots[0][0] + (mots[1]?.[0] || '')).toUpperCase();
    }

    /**
     * L'uid de la permission qui lie ce compte à ce service. S'il n'a pas été
     * retenu à la lecture, il est redemandé au serveur pour ce seul couple :
     * sans lui, le serveur refuse la suppression.
     */
    private async uidPermission(compte: Compte, service: Noeud, connu: string): Promise<string> {
        if (connu) return connu;

        const idsociete = service.idsociete || this.idsociete;
        const data = await this.lirePermissions(idsociete, compte.uid, service.uid);
        const lignes = this.analyserLignes(data);

        const exacte = lignes.find(l => l.services.includes(service.uid) && l.ligne);
        if (exacte) return exacte.ligne;

        // Le filtre par service peut être ignoré : on reprend alors toute la
        // société pour ce compte et l'on y cherche la bonne ligne.
        const large = this.analyserLignes(await this.lirePermissions(idsociete, compte.uid));
        return large.find(l => l.services.includes(service.uid) && l.ligne)?.ligne || '';
    }

    // ── Onglet « déjà attribués » ──────────────────────────

    ouvrirVue(vue: 'comptes' | 'attribues'): void {
        this.vue = vue;
        if (vue === 'attribues' && !this.attributionsChargees) this.chargerAttributions();
    }

    rafraichirAttributions(): void {
        this.attributionsChargees = false;
        this.chargerAttributions();
    }

    /**
     * Tout ce qui est accordé, compte par compte.
     *
     * Une requête par société, sans filtrer sur le compte : le serveur rend
     * alors les permissions de tout le monde et une seule passée suffit. S'il
     * ne rend rien ainsi, ou si ses lignes ne nomment aucun compte connu, la
     * question est reposée compte par compte — plus lent, mais sûr.
     */
    async chargerAttributions(): Promise<void> {
        if (this.isloadingAttributions) return;
        this.isloadingAttributions = true;
        await this.arbrePret;

        const cibles = this.aplatir(this.arbre)
            .filter(n => n.type === 'societe').map(n => n.uid);
        const societes = cibles.length ? cibles : [this.idsociete];

        // compte → service → ligne de permission et son état
        const parCompte = new Map<string, Map<string, {uid: string; active: boolean}>>();
        const retenir = (compte: string, service: string, ligne: string, active: boolean) => {
            if (!parCompte.has(compte)) parCompte.set(compte, new Map());
            parCompte.get(compte)!.set(service, {uid: ligne, active});
        };

        try {
            const globales = await Promise.all(societes.map(id => this.lirePermissions(id, '')));

            // Une ligne telle que le serveur l'envoie : c'est elle qui dira quel
            // champ porte l'uid de permission, tant que le contrat n'est pas fixé.
            const brute = globales.find(d => Array.isArray(d) ? d.length : !!d);

            globales.forEach(data => this.analyserLignes(data).forEach(l =>
                l.comptes.forEach(c => l.services.forEach(
                    service => retenir(c, service, l.ligne, l.active)))));

            if (!parCompte.size) {
                for (const compte of this.comptes) {
                    const rep = await Promise.all(
                        societes.map(id => this.lirePermissions(id, compte.uid)));
                    rep.forEach(data => this.analyserLignes(data).forEach(l =>
                        l.services.forEach(
                            service => retenir(compte.uid, service, l.ligne, l.active))));
                }
            }
        } catch {
            this.erreur = 'Lecture des services attribués impossible.';
        }

        const services = new Map(this.tousLesServices().map(s => [s.uid, s]));
        const noms = new Map(this.aplatir(this.arbre)
            .filter(n => n.type === 'societe').map(n => [n.uid, n.libelle]));

        this.attributions = this.comptes
            .map(compte => ({
                compte,
                services: [...(parCompte.get(compte.uid)
                    || new Map<string, {uid: string; active: boolean}>())]
                    .map(([uid, etat]) => ({
                        service: services.get(uid)!,
                        societe: noms.get(services.get(uid)?.idsociete || '') || '',
                        ligne: etat.uid,
                        active: etat.active,
                    }))
                    .filter(a => !!a.service)
                    .sort((a, b) => `${a.societe} ${a.service.libelle}`
                        .localeCompare(`${b.societe} ${b.service.libelle}`)),
            }))
            .filter(a => a.services.length);

        this.filtrerAttributions();
        this.attributionsChargees = true;
        this.isloadingAttributions = false;
    }

    filtrerAttributions(): void {
        const q = this.rechercheAttribution.trim().toLowerCase();
        if (!q) {
            this.attributionsFiltrees = this.attributions;
            return;
        }
        this.attributionsFiltrees = this.attributions
            .map(a => {
                const compte = `${a.compte.nom} ${a.compte.email} ${a.compte.role}`.toLowerCase();
                if (compte.includes(q)) return a;
                const services = a.services.filter(s =>
                    `${s.service.libelle} ${s.service.code} ${s.societe}`.toLowerCase().includes(q));
                return services.length ? {compte: a.compte, services} : null;
            })
            .filter((a): a is Attribution => a !== null);
    }

    get nbAttributions(): number {
        return this.attributions.reduce((n, a) => n + a.services.length, 0);
    }

    /** Depuis la liste, revenir à l'attribution avec ce compte ouvert. */
    modifierDepuisListe(compte: Compte): void {
        this.vue = 'comptes';
        this.choisirCompte(compte);
    }

    /** Un appel au point d'entrée, tracé et rendu tel quel. */
    private async poster(payload: any, libelle: string): Promise<{ ok: boolean; message: string }> {
        try {
            const res: any = await this.httService.postData(
                `${environment.api_url}api/:permission-docs`, payload, this.token).toPromise();
            return {
                ok: !!(res?.body?.status || res?.body?.success),
                message: res?.body?.message || 'refusé par le serveur',
            };
        } catch (err: any) {
            return {ok: false, message: err?.error?.err?.message || 'erreur réseau'};
        }
    }

    /** Activer ou désactiver une permission : `action: 4`. */
    private basculerEtat(idpermissiondocs: string, service: Noeud, compteUid: string,
                         actif: boolean): Promise<{ ok: boolean; message: string }> {
        return this.poster({
            action: 4,
            idpermissiondocs,
            idsociete: service.idsociete || this.idsociete,
            iduser_permission: compteUid,
            idservice_permission: service.uid,
            active_permission: actif,
        }, service.libelle);
    }

    estEnRetrait(compte: Compte, accorde: Accorde): boolean {
        return this.retraitEnCours === `${compte.uid}|${accorde.service.uid}`;
    }

    /**
     * Activer ou désactiver une permission depuis la liste.
     *
     * C'est le préalable à toute suppression : le serveur refuse d'effacer une
     * permission encore active.
     */
    async basculerActivation(compte: Compte, accorde: Accorde): Promise<void> {
        if (this.retraitEnCours) return;
        this.retraitEnCours = `${compte.uid}|${accorde.service.uid}`;

        const vers = !accorde.active;
        const r = await this.basculerEtat(accorde.ligne, accorde.service, compte.uid, vers);
        this.retraitEnCours = '';

        if (r.ok) {
            Swal.fire({
                toast: true, position: 'top-end', icon: 'success',
                title: vers ? 'Accès activé' : 'Accès désactivé',
                showConfirmButton: false, timer: 2200,
            });
            // L'écran d'octroi suit : une permission inactive n'ouvre rien.
            if (this.compteSelectionne?.uid === compte.uid) {
                vers ? this.coches.add(accorde.service.uid) : this.coches.delete(accorde.service.uid);
                vers ? this.initial.add(accorde.service.uid) : this.initial.delete(accorde.service.uid);
            }
        } else {
            Swal.fire({
                title: vers ? 'Activation impossible' : 'Désactivation impossible',
                text: r.message, icon: 'error', confirmButtonText: 'OK',
            });
        }

        this.rafraichirAttributions();
    }

    /** Retirer un accès depuis la liste, sans passer par les cases. */
    retirerAccorde(compte: Compte, accorde: Accorde): void {
        if (this.retraitEnCours) return;

        // Le serveur refuse d'effacer une permission active : la désactivation
        // est un geste séparé, volontaire, et c'est très bien ainsi.
        if (accorde.active) {
            Swal.fire({
                title: 'Désactivez d’abord cet accès',
                html: `« ${accorde.service.libelle} » est actif. Une permission active `
                    + `ne peut pas être supprimée : désactivez-la, puis supprimez-la.`,
                icon: 'info', confirmButtonText: 'OK',
            });
            return;
        }
        Swal.fire({
            title: 'Retirer cet accès ?',
            html: `« ${accorde.service.libelle} » ne sera plus consultable par `
                + `<b>${compte.nom || compte.email}</b>.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Retirer',
            cancelButtonText: 'Annuler',
            confirmButtonColor: '#B91C1C',
            cancelButtonColor: '#94A3B8',
            reverseButtons: true,
        }).then(r => {
            if (r.isConfirmed) this.envoyerRetrait(compte, accorde);
        });
    }

    private async envoyerRetrait(compte: Compte, accorde: Accorde): Promise<void> {
        this.retraitEnCours = `${compte.uid}|${accorde.service.uid}`;

        const idpermissiondocs = await this.uidPermission(compte, accorde.service, accorde.ligne);
        if (!idpermissiondocs) {
            this.retraitEnCours = '';
            Swal.fire({
                title: 'Retrait impossible',
                html: 'La ligne de permission qui accorde « '
                    + `${accorde.service.libelle} » est introuvable côté serveur, `
                    + 'et sa suppression l\'exige.',
                icon: 'error', confirmButtonText: 'OK',
            });
            return;
        }

        const r = await this.poster({
            action: 3,
            idpermissiondocs,
            idsociete: accorde.service.idsociete || this.idsociete,
            iduser_permission: compte.uid,
            idservice_permission: accorde.service.uid,
        }, accorde.service.libelle);

        this.retraitEnCours = '';

        if (r.ok) {
            Swal.fire({
                toast: true, position: 'top-end', icon: 'success',
                title: 'Accès retiré', showConfirmButton: false, timer: 2200,
            });
            if (this.compteSelectionne?.uid === compte.uid) {
                this.coches.delete(accorde.service.uid);
                this.initial.delete(accorde.service.uid);
            }
        } else {
            Swal.fire({
                title: 'Retrait impossible', text: r.message,
                icon: 'error', confirmButtonText: 'OK',
            });
        }

        // On relit plutôt que de supposer : le serveur a le dernier mot.
        this.rafraichirAttributions();
    }

    // ── Enregistrement ───────────────────────────────────────

    /**
     * Une requête par case changée — `action: 1` pour un service nouvellement
     * coché, `action: 3` pour un service décoché, auquel on joint l'uid de la
     * ligne de permission lue au chargement. `idsociete` est celui de la
     * société qui porte le service, et non celui de la session : l'écran
     * présente toutes les sociétés.
     *
     * Les appels sont enchaînés et non lancés en parallèle : une rafale
     * simultanée rendrait les erreurs du serveur impossibles à rattacher à une
     * ligne.
     */
    async enregistrer(): Promise<void> {
        if (!this.compteSelectionne || this.isSaving || !this.modifie) return;

        const compte = this.compteSelectionne;
        const ajouts = [...this.coches].filter(uid => !this.initial.has(uid));
        const retraits = [...this.initial].filter(uid => !this.coches.has(uid));
        const plat = this.tousLesServices();

        this.isSaving = true;
        let reussis = 0;
        const echecs: string[] = [];

        for (const uid of [...ajouts, ...retraits]) {
            const ajout = ajouts.includes(uid);
            const service = plat.find(s => s.uid === uid);
            const libelle = service?.libelle || uid;
            if (!service) continue;

            const connue = this.lignePermission.get(uid);

            if (ajout) {
                // Une ligne désactivée existe déjà : on la réactive plutôt que
                // d'en créer une seconde pour le même couple.
                const r = connue?.uid
                    ? await this.basculerEtat(connue.uid, service, compte.uid, true)
                    : await this.poster({
                        action: 1,
                        idsociete: service.idsociete || this.idsociete,
                        iduser_permission: compte.uid,
                        idservice_permission: uid,
                        active_permission: true,
                    }, libelle);

                r.ok ? reussis++ : echecs.push(`${libelle} : ${r.message}`);
                continue;
            }

            // Retrait : le serveur refuse d'effacer une permission active, il
            // faut donc la désactiver d'abord. Les deux temps s'enchaînent ici,
            // parce qu'une case décochée dit bien « cet accès n'existe plus ».
            const idpermissiondocs = await this.uidPermission(compte, service, connue?.uid || '');
            if (!idpermissiondocs) {
                echecs.push(`${libelle} : refusé (idpermissiondocs inconnu)`);
                continue;
            }

            const desactive = await this.basculerEtat(idpermissiondocs, service, compte.uid, false);
            if (!desactive.ok) {
                echecs.push(`${libelle} : ${desactive.message}`);
                continue;
            }

            const r = await this.poster({
                action: 3,
                idpermissiondocs,
                idsociete: service.idsociete || this.idsociete,
                iduser_permission: compte.uid,
                idservice_permission: uid,
            }, libelle);

            r.ok ? reussis++ : echecs.push(`${libelle} : ${r.message}`);
        }

        this.isSaving = false;

        if (!echecs.length) {
            Swal.fire({
                title: 'Accès enregistrés',
                html: `${this.coches.size} service(s) accordé(s) à « ${compte.nom || compte.email} ».`,
                icon: 'success',
                confirmButtonText: 'OK',
            });
        } else {
            Swal.fire({
                title: reussis ? 'Enregistrement partiel' : 'Enregistrement impossible',
                html: `${reussis} modification(s) appliquée(s).<br><br>`
                    + `<span style="color:#B91C1C">${echecs.join('<br>')}</span>`,
                icon: reussis ? 'warning' : 'error',
                confirmButtonText: 'OK',
            });
        }

        // On relit plutôt que de supposer : le serveur a le dernier mot.
        this.attributionsChargees = false;
        this.ouvrirCompte(compte);
    }

    annuler(): void {
        if (this.compteSelectionne) this.ouvrirCompte(this.compteSelectionne);
    }
}
