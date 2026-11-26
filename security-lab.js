(function() {
    const SVG_NS = 'http://www.w3.org/2000/svg';

    class NetworkSimulator {
        constructor() {
            this.state = 'IDLE'; // IDLE, ATTACK_SELECTED, INITIATING, TRAVERSING, INSPECTING, DETECTED, BLOCKING, BLOCKED, COMPLETE
            this.speed = 1;
            this.currentAttack = null;
            this.animationFrame = null;
            this.packets = [];
            this.ambientPackets = [];
            this.timers = [];
            this.lastTime = 0;
            this.ambientInterval = null;

            this.nodes = {
                internet:     { x: 600, y: 55,  label: 'Internet',        icon: '☁',  type: 'cloud' },
                attacker:     { x: 160, y: 55,  label: 'Attacker',        icon: '💀', type: 'threat' },
                fortigate:    { x: 600, y: 190, label: 'FortiGate NGFW',  icon: '🛡', type: 'firewall' },
                coreSwitch:   { x: 500, y: 340, label: 'Core Switch L3',  icon: '⬢',  type: 'switch' },
                accessSwitch: { x: 350, y: 500, label: 'Access Switch',   icon: '⬢',  type: 'switch' },
                webServer:    { x: 980, y: 250, label: 'Web Server',      icon: '🌐', type: 'server' },
                adServer:     { x: 980, y: 390, label: 'AD / DC',         icon: '🖥', type: 'server' },
                database:     { x: 980, y: 520, label: 'Database',        icon: '🗄', type: 'server' },
                pc1:          { x: 200, y: 650, label: 'Workstation 1',   icon: '💻', type: 'endpoint' },
                pc2:          { x: 500, y: 650, label: 'Workstation 2',   icon: '💻', type: 'endpoint' }
            };

            this.links = [
                { from: 'attacker', to: 'internet' },
                { from: 'internet', to: 'fortigate' },
                { from: 'fortigate', to: 'coreSwitch' },
                { from: 'coreSwitch', to: 'accessSwitch' },
                { from: 'coreSwitch', to: 'webServer' },
                { from: 'coreSwitch', to: 'adServer' },
                { from: 'coreSwitch', to: 'database' },
                { from: 'accessSwitch', to: 'pc1' },
                { from: 'accessSwitch', to: 'pc2' }
            ];

            this.scenarios = [
                {
                    id: 'arp-spoofing',
                    title: 'ARP Spoofing / MITM',
                    subtitle: 'Layer 2 MITM Attack',
                    icon: '🎭',
                    category: 'layer2',
                    severity: 'high',
                    description: 'Attacker sends spoofed ARP messages onto a LAN to associate their MAC address with the IP address of another host.',
                    source: 'pc2',
                    target: 'pc1',
                    path: ['pc2', 'accessSwitch', 'pc1'],
                    blockPoint: 'accessSwitch',
                    mitigationName: 'Dynamic ARP Inspection (DAI)',
                    mitigationDetail: 'DAI intercepts, logs, and discards ARP packets with invalid IP-to-MAC address bindings.',
                    ciscoCommands: `! Enable DAI on VLAN 10\nip arp inspection vlan 10\n\n! Configure trust on uplink port\ninterface GigabitEthernet1/0/1\n ip arp inspection trust\n\n! Rate limit ARP requests on access ports\ninterface range GigabitEthernet1/0/2-24\n ip arp inspection limit rate 15`,
                    fortiosCommands: null,
                    phases: [
                        { type: 'initiate', delay: 0 },
                        { type: 'traverse', delay: 1000 },
                        { type: 'inspect', delay: 2500 },
                        { type: 'detect', delay: 3500 },
                        { type: 'block', delay: 4500 },
                        { type: 'log', delay: 5500 }
                    ],
                    logs: [
                        { level: 'alert', message: 'Unauthorized ARP response detected.', delay: 2000 },
                        { level: 'alert', message: 'ARP inspection failure: MAC/IP mismatch.', delay: 3500 },
                        { level: 'blocked', message: 'Malicious ARP packet dropped by DAI.', delay: 4500 }
                    ]
                },
                {
                    id: 'dhcp-starvation',
                    title: 'DHCP Starvation',
                    subtitle: 'Resource Exhaustion',
                    icon: '🚰',
                    category: 'layer2',
                    severity: 'high',
                    description: 'Attacker floods the DHCP server with requests using spoofed MAC addresses, exhausting the IP pool.',
                    source: 'pc2',
                    target: 'accessSwitch',
                    path: ['pc2', 'accessSwitch'],
                    blockPoint: 'accessSwitch',
                    mitigationName: 'DHCP Snooping Rate Limiting',
                    mitigationDetail: 'Limits the rate of DHCP packets received on a port to prevent starvation attacks.',
                    ciscoCommands: `! Enable DHCP Snooping globally and for VLAN 10\nip dhcp snooping\nip dhcp snooping vlan 10\n\n! Apply rate limiting on access port\ninterface GigabitEthernet1/0/2\n ip dhcp snooping limit rate 10`,
                    fortiosCommands: null,
                    phases: [
                        { type: 'initiate', delay: 0 },
                        { type: 'traverse', delay: 1000 },
                        { type: 'inspect', delay: 2000 },
                        { type: 'detect', delay: 3000 },
                        { type: 'block', delay: 4000 },
                        { type: 'log', delay: 5000 }
                    ],
                    logs: [
                        { level: 'warning', message: 'High volume of DHCP DISCOVER packets detected.', delay: 1500 },
                        { level: 'alert', message: 'DHCP rate exceeded on interface Gi1/0/2.', delay: 3000 },
                        { level: 'blocked', message: 'Port restricted: DHCP Snooping limit action triggered.', delay: 4000 }
                    ]
                },
                {
                    id: 'rogue-dhcp',
                    title: 'Rogue DHCP Server',
                    subtitle: 'Man-in-the-Middle',
                    icon: '😈',
                    category: 'layer2',
                    severity: 'critical',
                    description: 'An unauthorized DHCP server responds to client requests, providing a malicious gateway or DNS server.',
                    source: 'pc2',
                    target: 'pc1',
                    path: ['pc2', 'accessSwitch', 'pc1'],
                    blockPoint: 'accessSwitch',
                    mitigationName: 'DHCP Snooping Trust',
                    mitigationDetail: 'Ensures DHCP offers are only accepted from trusted ports connected to legitimate servers.',
                    ciscoCommands: `! Enable DHCP Snooping\nip dhcp snooping\n\n! Trust the uplink to actual DHCP server\ninterface GigabitEthernet1/0/1\n ip dhcp snooping trust\n\n! Access ports remain untrusted by default`,
                    fortiosCommands: null,
                    phases: [
                        { type: 'initiate', delay: 0 },
                        { type: 'traverse', delay: 1000 },
                        { type: 'inspect', delay: 2500 },
                        { type: 'detect', delay: 3500 },
                        { type: 'block', delay: 4500 },
                        { type: 'log', delay: 5500 }
                    ],
                    logs: [
                        { level: 'info', message: 'DHCP OFFER received from untrusted port Gi1/0/2.', delay: 3500 },
                        { level: 'alert', message: 'Unauthorized DHCP server detected.', delay: 3800 },
                        { level: 'blocked', message: 'Rogue DHCP OFFER dropped.', delay: 4500 }
                    ]
                },
                {
                    id: 'ip-spoofing',
                    title: 'IP Spoofing',
                    subtitle: 'Address Forgery',
                    icon: '🥸',
                    category: 'layer2',
                    severity: 'high',
                    description: 'Attacker sends packets with a forged source IP address to bypass access controls or hide identity.',
                    source: 'pc2',
                    target: 'coreSwitch',
                    path: ['pc2', 'accessSwitch', 'coreSwitch'],
                    blockPoint: 'accessSwitch',
                    mitigationName: 'IP Source Guard (IPSG)',
                    mitigationDetail: 'Filters traffic based on DHCP snooping binding database and static IP source entries.',
                    ciscoCommands: `! Enable IP Source Guard on access interface\ninterface GigabitEthernet1/0/2\n ip verify source\n ip verify source port-security`,
                    fortiosCommands: null,
                    phases: [
                        { type: 'initiate', delay: 0 },
                        { type: 'traverse', delay: 1000 },
                        { type: 'inspect', delay: 2500 },
                        { type: 'detect', delay: 3500 },
                        { type: 'block', delay: 4500 },
                        { type: 'log', delay: 5500 }
                    ],
                    logs: [
                        { level: 'info', message: 'Packet received with unverified source IP.', delay: 3500 },
                        { level: 'alert', message: 'Source IP binding mismatch in DHCP Snooping database.', delay: 3800 },
                        { level: 'blocked', message: 'Spoofed IP frame dropped by IPSG.', delay: 4500 }
                    ]
                },
                {
                    id: 'mac-flooding',
                    title: 'MAC Flooding',
                    subtitle: 'CAM Table Overflow',
                    icon: '🌊',
                    category: 'layer2',
                    severity: 'critical',
                    description: 'Attacker floods the switch with random source MAC addresses to fill the CAM table and force hub-like behavior.',
                    source: 'pc2',
                    target: 'accessSwitch',
                    path: ['pc2', 'accessSwitch'],
                    blockPoint: 'accessSwitch',
                    mitigationName: 'Port Security',
                    mitigationDetail: 'Restricts input to an interface by limiting and identifying MAC addresses of the stations allowed to access the port.',
                    ciscoCommands: `interface GigabitEthernet1/0/2\n switchport mode access\n switchport port-security\n switchport port-security maximum 3\n switchport port-security violation restrict\n switchport port-security mac-address sticky`,
                    fortiosCommands: null,
                    phases: [
                        { type: 'initiate', delay: 0 },
                        { type: 'traverse', delay: 1000 },
                        { type: 'inspect', delay: 2000 },
                        { type: 'detect', delay: 3000 },
                        { type: 'block', delay: 4000 },
                        { type: 'log', delay: 5000 }
                    ],
                    logs: [
                        { level: 'warning', message: 'Multiple rapid new source MACs detected on Gi1/0/2.', delay: 2000 },
                        { level: 'alert', message: 'Port security MAC limit exceeded.', delay: 3000 },
                        { level: 'blocked', message: 'Violation restrict action triggered: excess frames dropped.', delay: 4000 }
                    ]
                },
                {
                    id: 'stp-attack',
                    title: 'STP/BPDU Attack',
                    subtitle: 'Topology Manipulation',
                    icon: '🌲',
                    category: 'layer2',
                    severity: 'high',
                    description: 'Attacker sends malicious BPDU frames to become the Root Bridge and intercept traffic.',
                    source: 'pc2',
                    target: 'accessSwitch',
                    path: ['pc2', 'accessSwitch'],
                    blockPoint: 'accessSwitch',
                    mitigationName: 'BPDU Guard',
                    mitigationDetail: 'Disables interfaces that receive BPDUs, protecting the STP topology from unauthorized devices.',
                    ciscoCommands: `! Globally enable PortFast and BPDU Guard on all access ports\nspanning-tree portfast default\nspanning-tree portfast bpduguard default\n\n! Or per-interface\ninterface GigabitEthernet1/0/2\n spanning-tree portfast\n spanning-tree bpduguard enable`,
                    fortiosCommands: null,
                    phases: [
                        { type: 'initiate', delay: 0 },
                        { type: 'traverse', delay: 1000 },
                        { type: 'inspect', delay: 2000 },
                        { type: 'detect', delay: 3000 },
                        { type: 'block', delay: 4000 },
                        { type: 'log', delay: 5000 }
                    ],
                    logs: [
                        { level: 'alert', message: 'Superior BPDU received on edge port Gi1/0/2.', delay: 3000 },
                        { level: 'blocked', message: 'Interface Gi1/0/2 placed in err-disable state by BPDU Guard.', delay: 4000 }
                    ]
                },
                {
                    id: 'sql-injection',
                    title: 'SQL Injection',
                    subtitle: 'Web App Exploitation',
                    icon: '💉',
                    category: 'perimeter',
                    severity: 'critical',
                    description: 'Attacker crafts malicious SQL statements in web inputs to manipulate backend databases.',
                    source: 'attacker',
                    target: 'webServer',
                    path: ['attacker', 'internet', 'fortigate', 'coreSwitch', 'webServer'],
                    blockPoint: 'fortigate',
                    mitigationName: 'FortiGate IPS / WAF',
                    mitigationDetail: 'Deep packet inspection and web application firewall signatures block SQLi attempts.',
                    ciscoCommands: null,
                    fortiosCommands: `config ips sensor\n edit "Protect_WebServers"\n  config entries\n   edit 1\n    set action block\n    set application SQL\n    set severity high critical\n   next\n  end\nnext\nend\n\nconfig firewall policy\n edit 1\n  set srcintf "wan1"\n  set dstintf "dmz"\n  set srcaddr "all"\n  set dstaddr "Web_Server"\n  set action accept\n  set schedule "always"\n  set service "HTTP" "HTTPS"\n  set utm-status enable\n  set ips-sensor "Protect_WebServers"\n next\nend`,
                    phases: [
                        { type: 'initiate', delay: 0 },
                        { type: 'traverse', delay: 1000 },
                        { type: 'inspect', delay: 3000 },
                        { type: 'detect', delay: 4000 },
                        { type: 'block', delay: 5000 },
                        { type: 'log', delay: 6000 }
                    ],
                    logs: [
                        { level: 'info', message: 'HTTP POST request to web server.', delay: 3500 },
                        { level: 'alert', message: 'IPS signature match: SQL Injection attempt (UNION SELECT).', delay: 4000 },
                        { level: 'blocked', message: 'Request blocked by WAF/IPS profile.', delay: 5000 }
                    ]
                },
                {
                    id: 'syn-flood',
                    title: 'SYN Flood / DDoS',
                    subtitle: 'Volumetric DoS',
                    icon: '🌋',
                    category: 'perimeter',
                    severity: 'high',
                    description: 'Attacker sends a succession of SYN requests to consume server resources and make it unresponsive.',
                    source: 'attacker',
                    target: 'webServer',
                    path: ['attacker', 'internet', 'fortigate', 'coreSwitch', 'webServer'],
                    blockPoint: 'fortigate',
                    mitigationName: 'FortiGate DoS Policy',
                    mitigationDetail: 'Monitors and limits connection rates to prevent exhaustion of session tables and resources.',
                    ciscoCommands: null,
                    fortiosCommands: `config firewall DoS-policy\n edit 1\n  set interface "wan1"\n  set srcaddr "all"\n  set dstaddr "Web_Server"\n  set service "HTTP" "HTTPS"\n  config anomaly\n   edit "tcp_syn_flood"\n    set status enable\n    set action block\n    set threshold 2000\n   next\n  end\n next\nend`,
                    phases: [
                        { type: 'initiate', delay: 0 },
                        { type: 'traverse', delay: 500 },
                        { type: 'inspect', delay: 2000 },
                        { type: 'detect', delay: 3000 },
                        { type: 'block', delay: 4000 },
                        { type: 'log', delay: 5000 }
                    ],
                    logs: [
                        { level: 'warning', message: 'Abnormal TCP SYN rate detected from multiple sources.', delay: 2500 },
                        { level: 'alert', message: 'SYN flood anomaly threshold (2000/s) exceeded.', delay: 3000 },
                        { level: 'blocked', message: 'Source IPs blacklisted; DoS protection activated.', delay: 4000 }
                    ]
                }
            ];

            this.init();
        }

        init() {
            if (!document.getElementById('topology-container')) return;
            
            this.buildTopology();
            this.buildAttackCards();
            this.buildControls();
            this.setupTabs();
            
            document.getElementById('soc-clear')?.addEventListener('click', () => {
                const log = document.getElementById('soc-log');
                if (log) log.innerHTML = '';
            });

            this.startAmbient();
            
            this.animationFrame = requestAnimationFrame((t) => this.loop(t));
        }

        buildTopology() {
            const container = document.getElementById('topology-container');
            container.innerHTML = '';
            
            const svg = document.createElementNS(SVG_NS, 'svg');
            svg.setAttribute('viewBox', '0 0 1200 700');
            svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
            svg.style.width = '100%';
            svg.style.height = 'auto';

            // Defs
            const defs = document.createElementNS(SVG_NS, 'defs');
            
            const createGlow = (id, color) => {
                const filter = document.createElementNS(SVG_NS, 'filter');
                filter.setAttribute('id', id);
                filter.setAttribute('x', '-20%'); filter.setAttribute('y', '-20%');
                filter.setAttribute('width', '140%'); filter.setAttribute('height', '140%');
                
                const blur = document.createElementNS(SVG_NS, 'feGaussianBlur');
                blur.setAttribute('stdDeviation', '4');
                blur.setAttribute('result', 'blur');
                
                const composite = document.createElementNS(SVG_NS, 'feComposite');
                composite.setAttribute('in', 'SourceGraphic');
                composite.setAttribute('in2', 'blur');
                composite.setAttribute('operator', 'over');
                
                // Colorize the blur
                const flood = document.createElementNS(SVG_NS, 'feFlood');
                flood.setAttribute('flood-color', color);
                flood.setAttribute('result', 'glowColor');
                
                const composite2 = document.createElementNS(SVG_NS, 'feComposite');
                composite2.setAttribute('in', 'glowColor');
                composite2.setAttribute('in2', 'blur');
                composite2.setAttribute('operator', 'in');
                composite2.setAttribute('result', 'glow');

                const merge = document.createElementNS(SVG_NS, 'feMerge');
                const m1 = document.createElementNS(SVG_NS, 'feMergeNode'); m1.setAttribute('in', 'glow');
                const m2 = document.createElementNS(SVG_NS, 'feMergeNode'); m2.setAttribute('in', 'SourceGraphic');
                merge.appendChild(m1); merge.appendChild(m2);

                filter.appendChild(blur);
                filter.appendChild(flood);
                filter.appendChild(composite2);
                filter.appendChild(merge);
                
                return filter;
            };

            defs.appendChild(createGlow('glow-red', '#ef4444'));
            defs.appendChild(createGlow('glow-green', '#22c55e'));
            defs.appendChild(createGlow('glow-blue', '#3b82f6'));
            defs.appendChild(createGlow('glow-amber', '#f59e0b'));
            svg.appendChild(defs);

            // Zones
            const createZone = (x, y, w, h, fill, label) => {
                const g = document.createElementNS(SVG_NS, 'g');
                const rect = document.createElementNS(SVG_NS, 'rect');
                rect.setAttribute('x', x); rect.setAttribute('y', y);
                rect.setAttribute('width', w); rect.setAttribute('height', h);
                rect.setAttribute('fill', fill);
                rect.setAttribute('rx', '8');
                
                const text = document.createElementNS(SVG_NS, 'text');
                text.setAttribute('x', x + 10); text.setAttribute('y', y + 20);
                text.setAttribute('fill', '#94a3b8'); text.setAttribute('font-size', '12');
                text.setAttribute('font-weight', 'bold');
                text.textContent = label;
                
                g.appendChild(rect);
                g.appendChild(text);
                return g;
            };

            const zonesLayer = document.createElementNS(SVG_NS, 'g');
            zonesLayer.appendChild(createZone(0, 0, 1200, 120, 'rgba(127,29,29,0.08)', 'WAN / UNTRUSTED'));
            zonesLayer.appendChild(createZone(0, 120, 1200, 140, 'rgba(180,83,9,0.06)', 'PERIMETER SECURITY'));
            zonesLayer.appendChild(createZone(0, 260, 1200, 160, 'rgba(30,58,138,0.06)', 'CORE NETWORK'));
            zonesLayer.appendChild(createZone(850, 120, 350, 440, 'rgba(6,78,59,0.08)', 'DMZ / SERVERS'));
            zonesLayer.appendChild(createZone(0, 420, 1200, 280, 'rgba(88,28,135,0.06)', 'ACCESS LAYER'));
            svg.appendChild(zonesLayer);

            // Links
            this.linksLayer = document.createElementNS(SVG_NS, 'g');
            this.links.forEach(l => {
                const p1 = this.nodes[l.from];
                const p2 = this.nodes[l.to];
                if(p1 && p2) {
                    const line = document.createElementNS(SVG_NS, 'line');
                    line.setAttribute('id', `link-${l.from}-${l.to}`);
                    line.setAttribute('x1', p1.x); line.setAttribute('y1', p1.y);
                    line.setAttribute('x2', p2.x); line.setAttribute('y2', p2.y);
                    line.setAttribute('stroke', '#1e293b');
                    line.setAttribute('stroke-width', '2');
                    line.setAttribute('stroke-dasharray', '5,5');
                    this.linksLayer.appendChild(line);
                }
            });
            svg.appendChild(this.linksLayer);

            // Nodes
            this.nodesLayer = document.createElementNS(SVG_NS, 'g');
            Object.keys(this.nodes).forEach(id => {
                const node = this.nodes[id];
                const g = document.createElementNS(SVG_NS, 'g');
                g.setAttribute('id', `node-${id}`);
                g.setAttribute('transform', `translate(${node.x}, ${node.y})`);
                g.style.cursor = 'pointer';

                const rect = document.createElementNS(SVG_NS, 'rect');
                rect.setAttribute('x', '-25'); rect.setAttribute('y', '-20');
                rect.setAttribute('width', '50'); rect.setAttribute('height', '40');
                rect.setAttribute('rx', '6');
                
                let fill = '#1e293b';
                if(node.type === 'threat') fill = '#991b1b';
                else if(node.type === 'firewall') fill = '#0c4a6e';
                else if(node.type === 'switch') fill = '#1e1b4b';
                else if(node.type === 'server') fill = '#064e3b';
                
                rect.setAttribute('fill', fill);
                rect.setAttribute('stroke', '#334155');
                rect.setAttribute('stroke-width', '2');
                rect.classList.add('node-rect');

                const icon = document.createElementNS(SVG_NS, 'text');
                icon.setAttribute('text-anchor', 'middle');
                icon.setAttribute('dominant-baseline', 'central');
                icon.setAttribute('font-size', '18');
                icon.textContent = node.icon;

                const label = document.createElementNS(SVG_NS, 'text');
                label.setAttribute('y', '32');
                label.setAttribute('text-anchor', 'middle');
                label.setAttribute('fill', '#94a3b8');
                label.setAttribute('font-size', '11');
                label.textContent = node.label;

                const badge = document.createElementNS(SVG_NS, 'text');
                badge.setAttribute('y', '-25');
                badge.setAttribute('text-anchor', 'middle');
                badge.setAttribute('fill', '#fff');
                badge.setAttribute('font-size', '9');
                badge.setAttribute('font-weight', 'bold');
                badge.classList.add('node-badge');
                badge.style.display = 'none';

                g.appendChild(rect);
                g.appendChild(icon);
                g.appendChild(label);
                g.appendChild(badge);
                
                g.addEventListener('click', (e) => this.showNodeInfo(id, e));

                this.nodesLayer.appendChild(g);
                this.nodes[id].el = g;
            });
            svg.appendChild(this.nodesLayer);

            // Packets and Effects
            this.packetLayer = document.createElementNS(SVG_NS, 'g');
            this.effectsLayer = document.createElementNS(SVG_NS, 'g');
            svg.appendChild(this.packetLayer);
            svg.appendChild(this.effectsLayer);

            container.appendChild(svg);
        }

        buildAttackCards() {
            const list = document.getElementById('attack-list');
            if (!list) return;
            list.innerHTML = '';
            list.style.maxHeight = '600px';
            list.style.overflowY = 'auto';

            this.scenarios.forEach(sc => {
                const div = document.createElement('div');
                div.className = 'attack-card';
                div.style.display = 'flex';
                div.style.alignItems = 'center';
                div.style.gap = '12px';
                div.style.padding = '10px 14px';
                div.style.borderRadius = '0.75rem';
                div.style.backgroundColor = 'rgba(31,41,55,0.6)';
                div.style.border = '1px solid #374151';
                div.style.cursor = 'pointer';
                div.style.transition = 'all 0.2s';
                div.style.marginBottom = '8px';
                div.dataset.attack = sc.id;

                div.onmouseover = () => { if (this.currentAttack?.id !== sc.id) div.style.borderColor = 'rgba(14,165,233,0.5)'; };
                div.onmouseout = () => { if (this.currentAttack?.id !== sc.id) div.style.borderColor = '#374151'; };

                div.innerHTML = `
                    <div style="font-size: 24px">${sc.icon}</div>
                    <div style="flex: 1">
                        <h4 style="font-weight: bold; color: white; font-size: 14px; margin: 0">${sc.title}</h4>
                        <p style="color: #6b7280; font-size: 12px; margin: 0">${sc.subtitle}</p>
                    </div>
                    <span style="font-size: 10px; padding: 2px 6px; border-radius: 4px; font-weight: bold; text-transform: uppercase; ${sc.severity === 'critical' ? 'background: rgba(220,38,38,0.2); color: #f87171;' : 'background: rgba(234,179,8,0.2); color: #facc15;'}">${sc.severity}</span>
                `;

                div.addEventListener('click', () => this.selectAttack(sc.id));
                list.appendChild(div);
            });
        }

        buildControls() {
            const container = document.getElementById('sim-controls');
            if (!container) return;
            container.innerHTML = '';
            container.style.display = 'flex';
            container.style.gap = '8px';
            container.style.alignItems = 'center';

            const btnClass = "bg-gray-700 hover:bg-gray-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition";

            const btnPlay = document.createElement('button');
            btnPlay.textContent = '▶ Play';
            btnPlay.className = btnClass.replace('bg-gray-700 hover:bg-gray-600', 'bg-sky-600 hover:bg-sky-500');
            btnPlay.onclick = () => this.playSim();

            const btnPause = document.createElement('button');
            btnPause.textContent = '⏸ Pause';
            btnPause.className = btnClass;
            btnPause.onclick = () => this.pauseSim();

            const btnReset = document.createElement('button');
            btnReset.textContent = '↻ Reset';
            btnReset.className = btnClass;
            btnReset.onclick = () => this.resetSim();

            const speedSelect = document.createElement('select');
            speedSelect.className = "bg-gray-700 text-white px-2 py-2 rounded-lg text-sm outline-none";
            ['1x', '2x', '4x'].forEach((s, i) => {
                const opt = document.createElement('option');
                opt.value = [1, 2, 4][i];
                opt.textContent = s;
                speedSelect.appendChild(opt);
            });
            speedSelect.onchange = (e) => { this.speed = parseFloat(e.target.value); };

            this.statusSpan = document.createElement('span');
            this.statusSpan.style.marginLeft = 'auto';
            this.statusSpan.style.color = '#94a3b8';
            this.statusSpan.style.fontSize = '12px';
            this.statusSpan.style.fontWeight = 'bold';
            this.statusSpan.textContent = 'STATE: IDLE';

            container.appendChild(btnPlay);
            container.appendChild(btnPause);
            container.appendChild(btnReset);
            container.appendChild(speedSelect);
            container.appendChild(this.statusSpan);
        }

        setupTabs() {
            const tabsContainer = document.getElementById('cli-tabs');
            if (!tabsContainer) return;
            tabsContainer.innerHTML = '';
            tabsContainer.style.display = 'flex';
            tabsContainer.style.borderBottom = '1px solid #374151';

            ['Attack Info', 'Cisco IOS', 'FortiOS'].forEach(name => {
                const btn = document.createElement('button');
                btn.textContent = name;
                btn.className = 'bg-transparent text-gray-500 px-4 py-2 text-xs font-mono border-b-2 border-transparent hover:text-gray-300 transition';
                btn.dataset.tab = name;
                btn.onclick = () => this.switchTab(name);
                tabsContainer.appendChild(btn);
            });
        }

        switchTab(tabName) {
            const tabsContainer = document.getElementById('cli-tabs');
            const contentContainer = document.getElementById('cli-content');
            if(!tabsContainer || !contentContainer) return;
            
            Array.from(tabsContainer.children).forEach(btn => {
                if (btn.dataset.tab === tabName) {
                    btn.classList.add('border-sky-500', 'text-sky-400');
                    btn.classList.remove('border-transparent', 'text-gray-500');
                } else {
                    btn.classList.remove('border-sky-500', 'text-sky-400');
                    btn.classList.add('border-transparent', 'text-gray-500');
                }
            });

            if (!this.currentAttack) {
                contentContainer.innerHTML = '<div style="padding:16px; color:#6b7280; font-family:monospace">Select an attack scenario to view details.</div>';
                return;
            }

            contentContainer.innerHTML = '';
            contentContainer.style.padding = '16px';
            contentContainer.style.fontFamily = 'monospace';
            contentContainer.style.fontSize = '12px';
            contentContainer.style.color = '#e5e7eb';
            contentContainer.style.whiteSpace = 'pre-wrap';

            if (tabName === 'Attack Info') {
                contentContainer.innerHTML = `
<strong style="color:#38bdf8">Target:</strong> ${this.nodes[this.currentAttack.target].label}
<strong style="color:#38bdf8">Mitigation:</strong> ${this.currentAttack.mitigationName}
<br><br>
${this.currentAttack.description}
<br><br>
${this.currentAttack.mitigationDetail}
                `;
            } else if (tabName === 'Cisco IOS') {
                if (this.currentAttack.ciscoCommands) {
                    contentContainer.textContent = this.currentAttack.ciscoCommands;
                } else {
                    contentContainer.innerHTML = '<span style="color:#6b7280">N/A for this scenario.</span>';
                }
            } else if (tabName === 'FortiOS') {
                if (this.currentAttack.fortiosCommands) {
                    contentContainer.textContent = this.currentAttack.fortiosCommands;
                } else {
                    contentContainer.innerHTML = '<span style="color:#6b7280">N/A for this scenario.</span>';
                }
            }
        }

        selectAttack(id) {
            this.resetSim();
            this.currentAttack = this.scenarios.find(s => s.id === id);
            if(!this.currentAttack) return;

            document.querySelectorAll('.attack-card').forEach(card => {
                if (card.dataset.attack === id) {
                    card.style.borderColor = '#0ea5e9';
                    card.style.backgroundColor = 'rgba(12,74,110,0.3)';
                } else {
                    card.style.borderColor = '#374151';
                    card.style.backgroundColor = 'rgba(31,41,55,0.6)';
                }
            });

            this.switchTab('Attack Info');
            this.setState('ATTACK_SELECTED');
            this.stopAmbient();
            
            // Highlight source and target
            const src = this.nodes[this.currentAttack.source].el;
            const tgt = this.nodes[this.currentAttack.target].el;
            
            src.querySelector('.node-rect').setAttribute('stroke', '#ef4444');
            src.querySelector('.node-rect').setAttribute('filter', 'url(#glow-red)');
            tgt.querySelector('.node-rect').setAttribute('stroke', '#f59e0b');
            tgt.querySelector('.node-rect').setAttribute('filter', 'url(#glow-amber)');
            
            this.addLog('info', `Scenario selected: ${this.currentAttack.title}`);
        }

        setState(newState) {
            this.state = newState;
            if (this.statusSpan) {
                this.statusSpan.textContent = `STATE: ${newState}`;
            }
        }

        playSim() {
            if (!this.currentAttack || this.state === 'IDLE') return;
            if (this.state === 'ATTACK_SELECTED' || this.state === 'COMPLETE') {
                this.runAttackSequence();
            } else if (this.state === 'PAUSED') {
                // Not fully implemented pause/resume time tracking for simplicity
                this.resetSim();
                this.runAttackSequence();
            }
        }

        pauseSim() {
            if(this.state !== 'IDLE' && this.state !== 'COMPLETE' && this.state !== 'ATTACK_SELECTED') {
                this.setState('PAUSED');
                this.timers.forEach(t => clearTimeout(t.id));
                this.timers = [];
            }
        }

        resetSim() {
            this.setState('IDLE');
            this.timers.forEach(t => clearTimeout(t.id));
            this.timers = [];
            this.packets = [];
            this.packetLayer.innerHTML = '';
            this.effectsLayer.innerHTML = '';
            
            Object.values(this.nodes).forEach(n => {
                const rect = n.el.querySelector('.node-rect');
                rect.setAttribute('stroke', '#334155');
                rect.removeAttribute('filter');
                const badge = n.el.querySelector('.node-badge');
                badge.style.display = 'none';
            });
            
            this.startAmbient();
            this.currentAttack = null;
            document.querySelectorAll('.attack-card').forEach(card => {
                card.style.borderColor = '#374151';
                card.style.backgroundColor = 'rgba(31,41,55,0.6)';
            });
        }

        addLog(level, message) {
            const log = document.getElementById('soc-log');
            if(!log) return;
            
            const div = document.createElement('div');
            div.style.marginBottom = '4px';
            div.style.fontFamily = 'monospace';
            div.style.fontSize = '12px';
            
            const now = new Date();
            const time = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}:${now.getSeconds().toString().padStart(2,'0')}`;
            
            let color = '#22d3ee';
            if (level === 'warning') color = '#eab308';
            if (level === 'alert') color = '#ef4444';
            if (level === 'blocked') color = '#22c55e';

            div.innerHTML = `<span style="color:#6b7280">[${time}]</span> <span style="color:${color}; font-weight:bold">${level.toUpperCase()}:</span> <span style="color:#e5e7eb">${message}</span>`;
            
            log.appendChild(div);
            log.scrollTop = log.scrollHeight;
        }

        runAttackSequence() {
            this.setState('INITIATING');
            this.packets = [];
            this.packetLayer.innerHTML = '';
            this.effectsLayer.innerHTML = '';
            
            const attack = this.currentAttack;
            const pathNodes = attack.path.map(id => this.nodes[id]);
            
            let simStartTime = performance.now();

            const schedule = (delay, action) => {
                const id = setTimeout(() => {
                    if (this.state !== 'PAUSED' && this.state !== 'IDLE') action();
                }, delay / this.speed);
                this.timers.push({ id, delay });
            };

            attack.phases.forEach(phase => {
                schedule(phase.delay, () => {
                    if(phase.type === 'traverse') {
                        this.setState('TRAVERSING');
                        // spawn packets
                        for(let i=0; i<3; i++) {
                            setTimeout(() => this.spawnAttackPacket(pathNodes, attack.blockPoint), (i*300)/this.speed);
                        }
                    } else if (phase.type === 'inspect') {
                        this.setState('INSPECTING');
                        const blockNode = this.nodes[attack.blockPoint].el;
                        blockNode.querySelector('.node-rect').setAttribute('stroke', '#3b82f6');
                        blockNode.querySelector('.node-rect').setAttribute('filter', 'url(#glow-blue)');
                    } else if (phase.type === 'block') {
                        this.setState('BLOCKED');
                        this.createShieldEffect(this.nodes[attack.blockPoint]);
                        const blockNode = this.nodes[attack.blockPoint].el;
                        blockNode.querySelector('.node-rect').setAttribute('stroke', '#22c55e');
                        blockNode.querySelector('.node-rect').setAttribute('filter', 'url(#glow-green)');
                    }
                });
            });

            attack.logs.forEach(l => {
                schedule(l.delay, () => this.addLog(l.level, l.message));
            });

            const maxDelay = Math.max(...attack.phases.map(p=>p.delay)) + 1000;
            schedule(maxDelay, () => this.setState('COMPLETE'));
        }

        spawnAttackPacket(path, blockPoint) {
            const circle = document.createElementNS(SVG_NS, 'circle');
            circle.setAttribute('r', '4');
            circle.setAttribute('fill', '#ef4444');
            circle.setAttribute('filter', 'url(#glow-red)');
            this.packetLayer.appendChild(circle);
            
            this.packets.push({
                el: circle,
                path: path,
                blockPoint: blockPoint,
                progress: 0,
                speed: 0.005
            });
        }

        createShieldEffect(node) {
            const shield = document.createElementNS(SVG_NS, 'circle');
            shield.setAttribute('cx', node.x);
            shield.setAttribute('cy', node.y);
            shield.setAttribute('r', '0');
            shield.setAttribute('fill', 'none');
            shield.setAttribute('stroke', '#22c55e');
            shield.setAttribute('stroke-width', '3');
            shield.setAttribute('filter', 'url(#glow-green)');
            this.effectsLayer.appendChild(shield);

            let r = 0;
            let alpha = 1;
            
            const anim = () => {
                if(this.state === 'IDLE') return;
                r += 2 * this.speed;
                alpha -= 0.04 * this.speed;
                if(alpha <= 0) {
                    shield.remove();
                    return;
                }
                shield.setAttribute('r', r);
                shield.setAttribute('stroke', `rgba(34, 197, 94, ${alpha})`);
                requestAnimationFrame(anim);
            };
            requestAnimationFrame(anim);

            const badge = node.el.querySelector('.node-badge');
            badge.textContent = '🚫 BLOCKED';
            badge.style.display = 'block';
            badge.setAttribute('fill', '#4ade80');
        }

        startAmbient() {
            if(this.ambientInterval) clearInterval(this.ambientInterval);
            this.ambientInterval = setInterval(() => {
                if(this.state !== 'IDLE') return;
                const l = this.links[Math.floor(Math.random() * this.links.length)];
                const from = this.nodes[l.from];
                const to = this.nodes[l.to];
                
                const c = document.createElementNS(SVG_NS, 'circle');
                c.setAttribute('r', '2');
                c.setAttribute('fill', '#22d3ee');
                c.style.opacity = '0.4';
                this.packetLayer.appendChild(c);
                
                this.ambientPackets.push({
                    el: c,
                    path: Math.random() > 0.5 ? [from, to] : [to, from],
                    progress: 0,
                    speed: 0.005 + (Math.random()*0.01)
                });
            }, 500);
        }

        stopAmbient() {
            if(this.ambientInterval) clearInterval(this.ambientInterval);
            this.ambientPackets.forEach(p => p.el.remove());
            this.ambientPackets = [];
        }

        showNodeInfo(id, e) {
            e.stopPropagation();
            const node = this.nodes[id];
            
            let popover = document.getElementById('sl-popover');
            if(!popover) {
                popover = document.createElement('div');
                popover.id = 'sl-popover';
                popover.style.position = 'absolute';
                popover.style.backgroundColor = 'rgba(15, 23, 42, 0.95)';
                popover.style.border = '1px solid #334155';
                popover.style.borderRadius = '8px';
                popover.style.padding = '12px';
                popover.style.color = 'white';
                popover.style.fontSize = '12px';
                popover.style.zIndex = '1000';
                popover.style.pointerEvents = 'none';
                document.body.appendChild(popover);
            }

            popover.innerHTML = `
                <div style="font-weight:bold; font-size:14px; margin-bottom:4px">${node.label}</div>
                <div style="color:#94a3b8">Type: ${node.type}</div>
            `;
            
            popover.style.display = 'block';
            popover.style.left = e.pageX + 15 + 'px';
            popover.style.top = e.pageY + 15 + 'px';

            const hide = () => {
                popover.style.display = 'none';
                document.removeEventListener('click', hide);
            };
            setTimeout(() => document.addEventListener('click', hide), 10);
        }

        loop(timestamp) {
            if(!this.lastTime) this.lastTime = timestamp;
            const dt = timestamp - this.lastTime;
            this.lastTime = timestamp;

            const updatePackets = (pkts, isAttack) => {
                for (let i = pkts.length - 1; i >= 0; i--) {
                    let p = pkts[i];
                    p.progress += p.speed * this.speed * (dt / 16);
                    
                    const totalSegments = p.path.length - 1;
                    const overallProgress = p.progress * totalSegments;
                    const segmentIndex = Math.floor(overallProgress);
                    
                    if (segmentIndex >= totalSegments) {
                        p.el.remove();
                        pkts.splice(i, 1);
                        continue;
                    }

                    const segmentProgress = overallProgress - segmentIndex;
                    const p1 = p.path[segmentIndex];
                    const p2 = p.path[segmentIndex + 1];

                    // Check block logic for attack packets
                    if (isAttack && p2.label === this.nodes[p.blockPoint].label && this.state === 'BLOCKED') {
                        if (segmentProgress > 0.5) { // Stop at middle of link or slightly past
                            p.el.setAttribute('fill', '#ef4444');
                            setTimeout(() => p.el.remove(), 200);
                            pkts.splice(i, 1);
                            continue;
                        }
                    }

                    const x = p1.x + (p2.x - p1.x) * segmentProgress;
                    const y = p1.y + (p2.y - p1.y) * segmentProgress;
                    p.el.setAttribute('cx', x);
                    p.el.setAttribute('cy', y);
                }
            };

            if(this.state !== 'PAUSED') {
                updatePackets(this.packets, true);
                updatePackets(this.ambientPackets, false);
            }

            this.animationFrame = requestAnimationFrame((t) => this.loop(t));
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        new NetworkSimulator();
    });

})();
