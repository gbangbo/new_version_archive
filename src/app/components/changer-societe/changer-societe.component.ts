import {Component, OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {NzToolTipModule} from 'ng-zorro-antd/tooltip';

import {CardComponent} from '../../shared/components/ui/card/card.component';
import {FeatherIconComponent} from '../../shared/components/ui/feather-icon/feather-icon.component';
import {Authorization} from '../../protect/authorization.service';
import {HttpService} from '../../core/http.service';
import {environment} from '../../../environments/environment';

interface SocieteItem {
    uid: string;
    raison: string;
    code: string;
    localisation: string;
    logo: string;
    /** Celle sur laquelle la session travaille en ce moment. */
    active: boolean;
}

/**
 * ══ CHANGER DE SOCIÉTÉ ══════════════════════════════════════════════════════
 *
 * Les sociétés **du compte connecté**, et elles seules : celle sur laquelle la
 * session travaille, cochée, plus celles auxquelles l'écran « Accès société »
 * lui a donné droit.
 *
 * Endpoints :
 *   GET auth/:save-acces-societe?idusers=<moi>&idsociete=  → mes accès
 *   GET auth/:savesociete?code_societe=                    → le détail des sociétés
 *
 * La lecture des accès ne porte que des uid : le détail (raison sociale, code,
 * logo) vient de la liste des sociétés, que l'on croise avec eux. Si le filtrage
 * par compte ne rend rien, la question est reposée société par société — le
 * point d'entrée n'est pas documenté, et une liste vide ne doit pas être prise
 * pour « aucun accès ».
 *
 * La société active est toujours présente, même si aucun accès n'est déclaré :
 * c'est celle de la session, on y travaille déjà.
 */
@Component({
    selector: 'app-changer-societe',
    imports: [CommonModule, FormsModule, NzToolTipModule, CardComponent, FeatherIconComponent],
    templateUrl: './changer-societe.component.html',
    styleUrl: './changer-societe.component.scss',
})
export class ChangerSocieteComponent implements OnInit {

    private users: any = {};

    isloading = false;
    erreur = '';

    societes: SocieteItem[] = [];
    recherche = '';
    societesFiltrees: SocieteItem[] = [];

    /** uid de la société choisie dans la liste : l'active au départ. */
    choisie = '';

    constructor(private autor: Authorization, private httService: HttpService) {
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.choisie = this.idsociete;
        this.charger();
    }

    private get idsociete(): string {
        return this.users?.datasociete?.uid || this.users?.uidsociete || '';
    }

    private get iduser(): string {
        return this.users?.datausers?.uid || this.users?.uid || '';
    }

    private get token(): string {
        return this.users?.access_token || '';
    }

    get societeActive(): SocieteItem | undefined {
        return this.societes.find(s => s.active);
    }

    // ── Chargement ───────────────────────────────────────────

    async charger(): Promise<void> {
        this.isloading = true;
        try {
            const toutes = await this.listerSocietes();
            const accordees = await this.lireMesAcces(toutes);

            // La société de la session en premier : c'est le point de départ.
            const retenues = new Set<string>(accordees);
            if (this.idsociete) retenues.add(this.idsociete);

            this.societes = toutes
                .filter(s => retenues.has(s.uid))
                .map(s => ({...s, active: s.uid === this.idsociete}))
                .sort((a, b) => Number(b.active) - Number(a.active)
                    || a.raison.localeCompare(b.raison));

            // La société de la session peut ne pas figurer dans la liste
            // générale (droits de lecture restreints) : on la reconstitue
            // depuis la session plutôt que de présenter un écran vide.
            if (this.idsociete && !this.societes.some(s => s.active)) {
                this.societes.unshift({
                    uid: this.idsociete,
                    raison: this.users?.datasociete?.raison_sociale || '—',
                    code: this.users?.datasociete?.code_societe || '',
                    localisation: this.users?.datasociete?.localisation || '',
                    logo: this.users?.datasociete?.logo || '',
                    active: true,
                });
            }

            this.filtrer();
        } catch {
            this.erreur = 'Chargement des sociétés impossible.';
        }
        this.isloading = false;
    }

    /** Toutes les sociétés, à plat : l'arbre ne sert pas à choisir où l'on travaille. */
    private listerSocietes(): Promise<SocieteItem[]> {
        return this.httService.getData(
            `${environment.api_url}auth/:savesociete?code_societe=`,
            false, this.token
        ).toPromise()
            .then((res: any) => {
                if (!(res?.body?.status || res?.body?.success)) return [];
                const sortie: SocieteItem[] = [];
                const parcourir = (liste: any[]) => (liste || []).forEach(e => {
                    if (e?.uid) {
                        sortie.push({
                            uid: e.uid,
                            raison: e?.raison_sociale || e?.libelle || '—',
                            code: e?.code_societe || '',
                            localisation: e?.localisation || '',
                            logo: e?.logo || '',
                            active: false,
                        });
                    }
                    if (e?.children?.length) parcourir(e.children);
                });
                parcourir(res.body.data || []);
                return sortie;
            })
            .catch(() => []);
    }

    /** Les uid des sociétés accordées au compte connecté. */
    private async lireMesAcces(toutes: SocieteItem[]): Promise<string[]> {
        const connues = new Set(toutes.map(s => s.uid));

        const lire = (idsociete = ''): Promise<any> => this.httService.getData(
            `${environment.api_url}auth/:save-acces-societe?idusers=${this.iduser}&idsociete=${idsociete}`,
            false, this.token
        ).toPromise()
            .then((res: any) => (res?.body?.status || res?.body?.success) ? res.body.data : null)
            .catch(() => null);

        const extraire = (data: any): string[] => {
            const rows: any[] = Array.isArray(data) ? data : (data ? [data] : []);
            return rows.map(row => {
                // Les champs sont lus nommément : une ligne embarque le profil du
                // compte, donc sa société de rattachement, qu'il ne faut pas
                // confondre avec une société accordée.
                const candidats = [row?.uid_societe, row?.datasociete, row?.idsociete, row?.societe];
                for (const c of candidats) {
                    const uid = (c && typeof c === 'object') ? c.uid : c;
                    if (typeof uid === 'string' && connues.has(uid)) return uid;
                }
                return '';
            }).filter(Boolean);
        };

        let uids = extraire(await lire());
        if (!uids.length) {
            // Le filtre par compte seul ne rend rien : on interroge société par société.
            const parSociete = await Promise.all(toutes.map(s => lire(s.uid)));
            uids = parSociete.flatMap(extraire);
        }

        return uids;
    }

    // ── Recherche et choix ───────────────────────────────────

    filtrer(): void {
        const q = this.recherche.trim().toLowerCase();
        this.societesFiltrees = !q
            ? this.societes
            : this.societes.filter(s =>
                `${s.raison} ${s.code} ${s.localisation}`.toLowerCase().includes(q));
    }

    choisir(s: SocieteItem): void {
        this.choisie = s.uid;
    }

    estChoisie(s: SocieteItem): boolean {
        return this.choisie === s.uid;
    }

    get changement(): boolean {
        return !!this.choisie && this.choisie !== this.idsociete;
    }

    initiales(nom: string): string {
        const mots = (nom || '').trim().split(/\s+/).filter(Boolean);
        if (!mots.length) return '?';
        return (mots[0][0] + (mots[1]?.[0] || '')).toUpperCase();
    }

    /** Un logo S3 périmé renvoie 404 : on retombe sur les initiales. */
    logoCasse(s: SocieteItem): void {
        s.logo = '';
    }
}
