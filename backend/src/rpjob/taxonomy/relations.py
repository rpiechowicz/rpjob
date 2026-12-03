"""How skills stand to each other: what using one means for sure, and what is only close.

IMPLIES is certain: whoever writes Nuxt writes Vue.js, whoever works in PostgreSQL writes SQL, a CKA
holder runs Kubernetes. The CV reading adds the implied skill with the same months, marked as
implied ("HTML from Vue.js"); an offer asking for it is matched.

NEAR is a likeness, never a match: PostgreSQL beside an advert's "MySQL", Playwright beside
"Cypress". The score gives half the credit for it and the CV tab says what in the CV is close.
"""

IMPLIES: dict[str, tuple[str, ...]] = {
    # Frontend
    "Nuxt": ("Vue.js", "JavaScript"), "Pinia": ("Vue.js",), "Vuex": ("Vue.js",), "Vuetify": ("Vue.js",), "Quasar": ("Vue.js",),
    "Vue.js": ("JavaScript", "HTML", "CSS"), "React": ("JavaScript", "HTML", "CSS"), "Angular": ("JavaScript", "HTML", "CSS"),
    "Svelte": ("JavaScript", "HTML", "CSS"), "TypeScript": ("JavaScript",),
    "Next.js": ("React", "JavaScript"), "React Native": ("React", "JavaScript"), "Redux": ("React",),
    "NgRx": ("Angular", "RxJS"), "Tailwind": ("CSS",),
    # Backend
    "NestJS": ("Node.js",), "Express.js": ("Node.js",), "Laravel": ("PHP",), "Symfony": ("PHP",), "PHPUnit": ("PHP",),
    "Doctrine": ("PHP", "ORM"), "Magento": ("PHP",),
    "Spring": ("Java",), "Hibernate": ("Java", "ORM"), "JUnit": ("Java",), "Mockito": ("Java",), "Quarkus": ("Java",), "Maven": ("Java",),
    "JBoss": ("Java",), "WebLogic": ("Java",), "Tomcat": ("Java",), "Spock": ("Groovy",), "Apache Camel": ("Java", "System Integration"),
    "ABAP": ("SAP",), "Django": ("Python",), "FastAPI": ("Python",), "Flask": ("Python",), "pandas": ("Python",),
    "NumPy": ("Python",), "pytest": ("Python",), "Celery": ("Python",), "SQLAlchemy": ("Python", "ORM"), "Pydantic": ("Python",),
    "Alembic": ("Python",), "scikit-learn": ("Python", "Machine Learning"), "PyTorch": ("Python", "Machine Learning"),
    "TensorFlow": ("Machine Learning",), "Computer Vision": ("Machine Learning",), "NLP": ("Machine Learning",),
    ".NET": ("C#",), "Entity Framework": (".NET", "ORM"), "Prisma": ("ORM",), "xUnit": (".NET",), "NUnit": (".NET",),
    "Ruby on Rails": ("Ruby",), "Kotlin Multiplatform": ("Kotlin",), "MockK": ("Kotlin",),
    # Mobile
    "Swift": ("iOS",), "Objective-C": ("iOS",), "Jetpack Compose": ("Android", "Kotlin"), "Flutter": ("Dart",),
    "Espresso": ("Android",),
    # Data
    "PostgreSQL": ("SQL",), "MySQL": ("SQL",), "MS SQL": ("SQL",), "Oracle": ("SQL",), "PL/SQL": ("SQL", "Oracle"),
    "SQLite": ("SQL",), "DB2": ("SQL",), "Teradata": ("SQL", "Data Warehouse"), "PostGIS": ("PostgreSQL",),
    "Snowflake": ("SQL", "Data Warehouse"), "BigQuery": ("SQL", "Data Warehouse", "GCP"), "Redshift": ("SQL", "Data Warehouse", "AWS"),
    "MongoDB": ("NoSQL",), "Redis": ("NoSQL",), "Cassandra": ("NoSQL",), "Cosmos DB": ("NoSQL", "Azure"), "Neo4j": ("NoSQL",),
    "dbt": ("SQL", "ETL"), "Airflow": ("ETL",), "Informatica": ("ETL",), "SSIS": ("ETL", "MS SQL"), "SSRS": ("MS SQL",),
    "DataStage": ("ETL",), "Ab Initio": ("ETL",), "NiFi": ("ETL",), "Azure Data Factory": ("Azure", "ETL"),
    "Databricks": ("Apache Spark",), "Microsoft Fabric": ("Azure",),
    "Power BI": ("Data Visualization",), "Tableau": ("Data Visualization",), "Looker": ("Data Visualization",),
    "Qlik": ("Data Visualization",), "VBA": ("Excel",),
    # Cloud and operations
    "Terraform": ("IaC",), "Pulumi": ("IaC",), "Bicep": ("IaC", "Azure"), "Ansible": ("IaC",), "ArgoCD": ("GitOps", "Kubernetes"),
    "Helm": ("Kubernetes",), "Prometheus": ("Observability",), "Grafana": ("Observability",), "Datadog": ("Observability",),
    "Dynatrace": ("Observability",), "New Relic": ("Observability",), "OpenTelemetry": ("Observability",),
    "Zabbix": ("Observability",), "Nagios": ("Observability",),
    "Hyper-V": ("Virtualization",), "VMware": ("Virtualization",), "Proxmox": ("Virtualization",),
    "Windows Server": ("Windows",), "Yocto": ("Linux",),
    # Testing
    "Selenium": ("Test Automation",), "Cypress": ("Test Automation",), "Playwright": ("Test Automation",),
    "Appium": ("Test Automation",), "Robot Framework": ("Test Automation",), "REST Assured": ("API Testing", "Test Automation"),
    "Postman": ("API Testing",), "SoapUI": ("API Testing", "SOAP"), "JMeter": ("Performance Testing",),
    "Gatling": ("Performance Testing",), "k6": ("Performance Testing",), "TestRail": ("Test Design",), "Xray": ("Test Design",),
    "Zephyr": ("Test Design",), "Cucumber": ("BDD",),
    # Analysis and management
    "Camunda": ("BPMN",), "Enterprise Architect": ("UML",), "ArchiMate": ("Enterprise Architecture",),
    "TOGAF": ("Enterprise Architecture",), "PRINCE2": ("Project Management",), "PMP": ("Project Management",),
    "IPMA": ("Project Management",), "AgilePM": ("Project Management",), "ITIL": ("ITSM",), "ServiceNow": ("ITSM",),
    "MS Project": ("Project Management",),
    # Networks and security
    "CCNA": ("Cisco", "Routing & Switching"), "CCNP": ("Cisco", "Routing & Switching"), "OSPF": ("Routing & Switching",),
    "BGP": ("Routing & Switching",), "Fortinet": ("Firewall",), "Palo Alto": ("Firewall",),
    "Splunk": ("SIEM",), "QRadar": ("SIEM",), "Burp Suite": ("Penetration Testing",), "Metasploit": ("Penetration Testing",),
    "OWASP": ("Application Security",), "CyberArk": ("IAM",), "Okta": ("IAM",), "SailPoint": ("IAM",), "Keycloak": ("IAM",),
    # Platforms
    "SOAP": ("Web Services",), "REST API": ("Web Services",), "UiPath": ("RPA",), "MuleSoft": ("System Integration",),
    "Boomi": ("System Integration",), "SAP": ("ERP",),
    "MQTT": ("IoT",), "FreeRTOS": ("RTOS",),
}

#: An advert's skill -> what in a CV comes close to it (half the credit, and a hint beside the gap)
NEAR: dict[str, tuple[str, ...]] = {
    "REST API": ("Node.js", "NestJS", "FastAPI", "Express.js", "Django", "Flask", "Spring", ".NET", "Laravel", "Symfony",
                 "Ruby on Rails", "GraphQL"),
    "GraphQL": ("REST API",),
    "PostgreSQL": ("MySQL", "MS SQL", "Oracle"), "MySQL": ("PostgreSQL", "MS SQL", "Oracle"),
    "MS SQL": ("PostgreSQL", "MySQL", "Oracle"), "Oracle": ("PostgreSQL", "MySQL", "MS SQL"),
    "MongoDB": ("Cosmos DB", "Redis"), "Kafka": ("RabbitMQ", "IBM MQ"), "RabbitMQ": ("Kafka", "IBM MQ"),
    "AWS": ("Azure", "GCP"), "Azure": ("AWS", "GCP"), "GCP": ("AWS", "Azure"),
    "Kubernetes": ("Docker",), "Docker": ("Kubernetes",),
    "Terraform": ("Pulumi", "Bicep", "Ansible"), "Ansible": ("Terraform", "Puppet", "Chef"),
    "TypeScript": ("JavaScript",), "Next.js": ("React",), "Nuxt": ("Vue.js",), "React Native": ("React", "Flutter"),
    "Kotlin": ("Java",), "Java": ("Kotlin",), "Scala": ("Java",), "Swift": ("Objective-C",), "Objective-C": ("Swift",),
    "Jest": ("Vitest", "Jasmine"), "Vitest": ("Jest",), "Cypress": ("Playwright", "Selenium"), "Playwright": ("Cypress", "Selenium"),
    "Selenium": ("Playwright", "Cypress"), "Test Automation": ("Selenium", "Cypress", "Playwright"),
    "Microservices": ("Docker", "Kubernetes", "Kafka", "Event-Driven Architecture"),
    "Event-Driven Architecture": ("Kafka", "RabbitMQ", "Microservices"),
    "Distributed Systems": ("Microservices", "Kafka", "Kubernetes"),
    "Software Architecture": ("Microservices", "DDD", "Clean Architecture", "Event-Driven Architecture", "CQRS",
                              "Solution Architecture"),
    "Solution Architecture": ("Software Architecture", "Enterprise Architecture", "Cloud Architecture"),
    "Cloud Architecture": ("AWS", "Azure", "GCP"),
    "UX Design": ("Figma", "Adobe XD", "Sketch", "Prototyping", "UX Research"), "Design System": ("Storybook", "Figma"),
    "Data Analysis": ("SQL", "pandas", "Excel", "Power BI", "Tableau"), "Data Modeling": ("SQL", "Data Warehouse", "dbt"),
    "ETL": ("Apache Spark", "Databricks", "Kafka"), "Power BI": ("Tableau", "Looker", "Qlik"), "Tableau": ("Power BI", "Looker", "Qlik"),
    "Business Analysis": ("Requirements Analysis", "System Analysis", "BPMN", "UML", "User Stories"),
    "System Analysis": ("UML", "BPMN", "Requirements Analysis", "Business Analysis"),
    "Requirements Analysis": ("Business Analysis", "System Analysis", "User Stories", "Use Cases"),
    "BPMN": ("BPM",), "BPM": ("BPMN",), "Manual Testing": ("Test Design", "ISTQB", "Test Automation"),
    "ITSM": ("IT Support",), "IT Support": ("ITSM", "Windows", "Active Directory", "Microsoft 365"),
    "Network Security": ("Firewall", "Fortinet", "Palo Alto", "VPN"), "Penetration Testing": ("Nmap", "OWASP"),
    "Product Management": ("Project Management",), "Project Management": ("Product Management", "Scrum Master"),
}


def implied_by(names: list[str]) -> dict[str, str]:
    """What the names imply, each with the first name it follows from, transitively (Nuxt -> Vue.js -> HTML)."""
    out: dict[str, str] = {}
    have = set(names)
    queue = list(names)
    while queue:
        name = queue.pop(0)
        for implied in IMPLIES.get(name, ()):
            if implied not in have:
                have.add(implied)
                out[implied] = name
                queue.append(implied)
    return out
